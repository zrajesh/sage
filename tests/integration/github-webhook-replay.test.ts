/**
 * GitHub webhook replays, floods and retention (ADR-131): a signed body replayed under a fresh
 * delivery ID is dropped, deliveries are counted before the signature check, and events older than
 * 7 days are deleted for every owner.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listWebhookEvents } from "@/server/modules/github/repository";
import { setRepositoryAccess, type GithubDeps } from "@/server/modules/github/service";
import {
  pruneWebhookEventsForOwners,
  receiveGithubWebhook,
} from "@/server/modules/github/webhooks";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedGithubApi } from "@/server/platform/github/simulated-github";
import { signWebhookBody } from "@/server/platform/github/webhook-signature";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const notes = "sim-owner/notes-app";
const secret = "synthetic-webhook-secret";
const receivedAt = new Date("2026-03-10T08:00:00Z");
/** Documentation-range addresses (RFC 5737): GitHub's delivery address and an attacker's. */
const github = "192.0.2.10";
const attacker = "203.0.113.66";

function deps(userId = owner): GithubDeps {
  return {
    db: sql,
    userId,
    api: createSimulatedGithubApi(),
    accessToken: () =>
      Promise.resolve({
        status: "ok",
        accessToken: "sim-github-access-1-1",
        credentialId: uuidv7(),
      }),
  };
}

async function deliver(input: {
  event: string;
  payload: unknown;
  id: string;
  signWith?: string;
  now?: Date;
  client?: string;
}) {
  const { event, payload, id, signWith = secret, now = receivedAt, client = github } = input;
  const body = JSON.stringify(payload);
  return await receiveGithubWebhook({
    db: sql,
    secret,
    body,
    signature: signWebhookBody(signWith, body),
    event,
    deliveryId: id,
    client,
    now,
  });
}

const opened = (title: string) => ({
  action: "opened",
  repository: { full_name: notes },
  pull_request: { number: 7, title },
});

async function eventsOf(userId: string) {
  return await withOwner(sql, userId, (tx) => listWebhookEvents(tx, 10));
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  for (const [id, githubId] of [
    [owner, "9211"],
    [stranger, "9212"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${githubId}, ${`sim-${githubId}`})`,
    );
  }
});
beforeEach(async () => {
  for (const userId of [owner, stranger]) {
    await withOwner(sql, userId, async (tx) => {
      await tx`delete from github_repositories`;
      await tx`delete from webhook_events`;
    });
  }
  await sql`delete from rate_limit_buckets where bucket like 'webhook:github:%'`;
});
afterAll(async () => {
  for (const userId of [owner, stranger]) {
    await withOwner(sql, userId, (tx) => tx`delete from users where id = ${userId}`);
  }
  await sql.end();
});

describe("webhook replays and floods (ADR-131, ADR-157)", () => {
  it("drops a signed body replayed under a fresh delivery ID", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    const payload = opened("Add search");
    const first = await deliver({ event: "pull_request", payload, id: "d-20" });
    const replay = await deliver({ event: "pull_request", payload, id: "d-21" });
    expect([first.status, replay.status]).toEqual(["recorded", "duplicate"]);
    expect(await eventsOf(owner)).toHaveLength(1);
  });

  it("a forged flood from one address never spends the limit of GitHub's address", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    const flood = new Date("2026-03-10T09:00:00Z");
    for (let index = 0; index < 300; index += 1) {
      await expect(
        deliver({
          event: "ping",
          payload: {},
          id: `f-${index}`,
          signWith: "forged",
          now: flood,
          client: attacker,
        }),
      ).rejects.toMatchObject({ status: 401 });
    }
    // The flooding address is now refused before its signature is even checked...
    await expect(
      deliver({
        event: "ping",
        payload: {},
        id: "f-300",
        signWith: "forged",
        now: flood,
        client: attacker,
      }),
    ).rejects.toMatchObject({ status: 429 });
    // ...while a signed delivery from GitHub's address in the same minute is recorded.
    const signed = await deliver({
      event: "pull_request",
      payload: opened("Late"),
      id: "d-22",
      now: flood,
    });
    expect(signed.status).toBe("recorded");
  });

  it("caps signed deliveries across all addresses after the signature check", async () => {
    const minute = new Date("2026-03-10T10:00:00Z");
    for (let index = 0; index < 300; index += 1) {
      const client = `198.51.100.${String(index % 250)}`;
      const result = await deliver({
        event: "ping",
        payload: {},
        id: `s-${index}`,
        now: minute,
        client,
      });
      expect(result.status).toBe("ignored");
    }
    await expect(
      deliver({ event: "ping", payload: {}, id: "s-300", now: minute, client: "203.0.113.9" }),
    ).rejects.toMatchObject({ status: 429 });
    const nextMinute = new Date("2026-03-10T10:01:00Z");
    const later = await deliver({ event: "ping", payload: {}, id: "s-301", now: nextMinute });
    expect(later.status).toBe("ignored");
  });
});

describe("webhook retention (architecture 03)", () => {
  it("deletes events older than 7 days for every owner and keeps the rest", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    await setRepositoryAccess(deps(stranger), { fullName: notes, access: "read" });
    const day = 24 * 60 * 60 * 1000;
    const now = new Date("2026-03-20T08:00:00Z");
    const at = (daysAgo: number) => new Date(now.getTime() - daysAgo * day);
    await deliver({ event: "pull_request", payload: opened("Old"), id: "r-1", now: at(8) });
    await deliver({ event: "pull_request", payload: opened("Edge"), id: "r-2", now: at(7) });
    await deliver({ event: "pull_request", payload: opened("New"), id: "r-3", now: at(1) });
    expect(await pruneWebhookEventsForOwners(sql, now)).toBe(2);
    for (const userId of [owner, stranger]) {
      const titles = (await eventsOf(userId)).map(({ title }) => title);
      expect(titles).toEqual(["New", "Edge"]);
    }
  });
});
