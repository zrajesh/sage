import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  listRepositoryChoices,
  readChosen,
  setRepositoryAccess,
  writeChosen,
  type GithubDeps,
} from "@/server/modules/github/service";
import type { AccessResult } from "@/server/modules/integrations/service";
import { listWebhookEvents, ownersOfRepository } from "@/server/modules/github/repository";
import { receiveGithubWebhook } from "@/server/modules/github/webhooks";
import { signWebhookBody } from "@/server/platform/github/webhook-signature";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedGithubApi } from "@/server/platform/github/simulated-github";
import type { GithubApi } from "@/server/platform/github/types";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const stranger = uuidv7();
const notes = "sim-owner/notes-app";
const website = "sim-owner/website";
const working: AccessResult = {
  status: "ok",
  accessToken: "sim-github-access-1-1",
  credentialId: uuidv7(),
};

let api: GithubApi;

function deps(input: { userId?: string; token?: AccessResult } = {}): GithubDeps {
  const { userId = owner, token = working } = input;
  return { db: sql, userId, api, accessToken: () => Promise.resolve(token) };
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, githubId] of [
    [owner, "9201"],
    [stranger, "9202"],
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
  api = createSimulatedGithubApi();
  await sql`truncate github_repositories, webhook_events`;
  await sql`delete from rate_limit_buckets where bucket like 'webhook:github:%'`;
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("choosing repositories (GH-1)", () => {
  it("lists every visible repository as not chosen until the owner chooses it", async () => {
    expect(await listRepositoryChoices(deps())).toEqual([
      expect.objectContaining({ fullName: notes, access: "none" }),
      expect.objectContaining({ fullName: website, access: "none" }),
    ]);
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    const choices = await listRepositoryChoices(deps());
    expect(choices.map(({ access }) => access)).toEqual(["read", "none"]);
    await setRepositoryAccess(deps(), { fullName: notes, access: "none" });
    expect((await listRepositoryChoices(deps()))[0]?.access).toBe("none");
  });

  it("refuses a repository the account cannot see", async () => {
    await expect(
      setRepositoryAccess(deps(), { fullName: "someone/else", access: "read" }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("audits every change of access", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "write" });
    const rows = await withOwner(
      sql,
      owner,
      (tx) => tx<{ target: string; details: { access: string } }[]>`
        select target, details from audit_logs where action = 'github.repository_access'
        order by id desc limit 1`,
    );
    expect(rows).toEqual([{ target: notes, details: { access: "write" } }]);
  });
});

describe("reading and writing", () => {
  it("reads only chosen repositories; others answer not found", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    const issues = await readChosen(deps(), notes, (token) =>
      api.listIssues({ token, repository: notes, state: "open" }),
    );
    expect(issues.length).toBeGreaterThan(0);
    await expect(
      readChosen(deps(), website, (token) =>
        api.listEntries({ token, repository: website, path: "" }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("keeps one owner's choices from another owner", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "write" });
    await expect(
      readChosen(deps({ userId: stranger }), notes, (token) =>
        api.listIssues({ token, repository: notes, state: "open" }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("refuses writes without the write grant (GH-4)", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    const create = (token: string) =>
      api.createIssue({ token, repository: notes, title: "New", body: "" });
    await expect(writeChosen(deps(), notes, create)).rejects.toMatchObject({ status: 403 });
    await setRepositoryAccess(deps(), { fullName: notes, access: "write" });
    expect(await writeChosen(deps(), notes, create)).toEqual({ number: 101 });
  });

  it("maps provider failures to safe errors", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "write" });
    const remove = (token: string) => api.deleteBranch({ token, repository: notes, name: "main" });
    await expect(writeChosen(deps(), notes, remove)).rejects.toMatchObject({
      status: 409,
      code: "github_conflict",
    });
    const missing = (token: string) => api.readFile({ token, repository: notes, path: "nope" });
    await expect(readChosen(deps(), notes, missing)).rejects.toMatchObject({ status: 404 });
  });

  it("asks to reconnect when the integration has no working token", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    const token: AccessResult = { status: "unavailable", reason: "needs_reconnect" };
    await expect(
      readChosen(deps({ token }), notes, (value) =>
        api.listIssues({ token: value, repository: notes, state: "open" }),
      ),
    ).rejects.toMatchObject({ code: "integration_unavailable" });
    const down: AccessResult = { status: "unavailable", reason: "provider_unavailable" };
    await expect(listRepositoryChoices(deps({ token: down }))).rejects.toMatchObject({
      status: 503,
    });
  });
});

describe("finding owners before sign-in (webhooks)", () => {
  it("finds who chose a repository and nothing else", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    expect(await ownersOfRepository(sql, notes)).toEqual([owner]);
    expect(await ownersOfRepository(sql, website)).toEqual([]);
    const unscoped = await sql`select count(*)::int as count from github_repositories`;
    expect(unscoped[0]?.count).toBe(0);
  });
});

const secret = "synthetic-webhook-secret";
const receivedAt = new Date("2026-03-10T08:00:00Z");
const client = "192.0.2.10";

async function deliver(input: { event: string; payload: unknown; id: string; signWith?: string }) {
  const { event, payload, id, signWith = secret } = input;
  const body = JSON.stringify(payload);
  return await receiveGithubWebhook({
    db: sql,
    secret,
    body,
    signature: signWebhookBody(signWith, body),
    event,
    deliveryId: id,
    client,
    now: receivedAt,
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

describe("webhooks (GH-3)", () => {
  it("refuses a delivery signed with another secret and records nothing", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    await expect(
      deliver({ event: "pull_request", payload: opened("x"), id: "d-1", signWith: "wrong" }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      receiveGithubWebhook({
        db: sql,
        secret: undefined,
        body: "{}",
        signature: signWebhookBody("", "{}"),
        event: "ping",
        deliveryId: "d-0",
        client,
        now: receivedAt,
      }),
    ).rejects.toMatchObject({ status: 401 });
    expect(await eventsOf(owner)).toEqual([]);
  });

  it("records an opened pull request once per delivery for the owner who chose the repository", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    const first = await deliver({
      event: "pull_request",
      payload: opened("Add search"),
      id: "d-2",
    });
    const again = await deliver({
      event: "pull_request",
      payload: opened("Add search"),
      id: "d-2",
    });
    expect([first.status, again.status]).toEqual(["recorded", "duplicate"]);
    expect(await eventsOf(owner)).toEqual([
      expect.objectContaining({ kind: "pull_request_opened", repository: notes, number: 7 }),
    ]);
    expect(await eventsOf(stranger)).toEqual([]);
  });

  it("keeps opened issues and failed checks, and drops everything else", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    const repository = { full_name: notes };
    const issue = { action: "opened", repository, issue: { number: 9, title: "Bug" } };
    const check = (conclusion: string) => ({
      action: "completed",
      repository,
      check_run: { name: "test", conclusion },
    });
    const results = [
      await deliver({ event: "issues", payload: issue, id: "d-3" }),
      await deliver({ event: "check_run", payload: check("failure"), id: "d-4" }),
      await deliver({ event: "check_run", payload: check("success"), id: "d-5" }),
      await deliver({ event: "issues", payload: { ...issue, action: "closed" }, id: "d-6" }),
      await deliver({ event: "ping", payload: { zen: "Keep it simple" }, id: "d-7" }),
    ];
    expect(results.map(({ status }) => status)).toEqual([
      "recorded",
      "recorded",
      "ignored",
      "ignored",
      "ignored",
    ]);
    const kinds = (await eventsOf(owner)).map(({ kind }) => kind).sort();
    expect(kinds).toEqual(["check_failed", "issue_opened"]);
  });
});

describe("webhook input", () => {
  it("ignores repositories nobody chose and cuts long untrusted titles", async () => {
    const elsewhere = { ...opened("x"), repository: { full_name: website } };
    expect(await deliver({ event: "pull_request", payload: elsewhere, id: "d-8" })).toEqual({
      status: "ignored",
    });
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    await deliver({ event: "pull_request", payload: opened("A".repeat(1000)), id: "d-9" });
    expect((await eventsOf(owner))[0]?.title).toHaveLength(300);
  });

  it("refuses a body that is not JSON and a missing delivery ID", async () => {
    const body = "not json";
    const signature = signWebhookBody(secret, body);
    const base = { db: sql, secret, body, signature, event: "issues", client, now: receivedAt };
    const invalid = { status: 400 };
    await expect(receiveGithubWebhook({ ...base, deliveryId: "d-10" })).rejects.toMatchObject(
      invalid,
    );
    await expect(receiveGithubWebhook({ ...base, deliveryId: null })).rejects.toMatchObject(
      invalid,
    );
  });
});

async function linkGithubAccount(userId: string, externalId: string): Promise<void> {
  await withOwner(
    sql,
    userId,
    (tx) => tx`
      insert into integration_accounts
        (id, user_id, provider, external_account_id, account_label, scopes, status, connected_at, last_checked_at)
      values (${uuidv7()}, ${userId}, 'github', ${externalId}, 'sim-owner', ${["repo"]}, 'active', now(), now())
      on conflict (user_id, provider) do update set external_account_id = excluded.external_account_id`,
  );
}

async function chosenAccess(userId: string): Promise<string[]> {
  return (await listRepositoryChoices(deps({ userId }))).map(({ access }) => access);
}

describe("grants follow the connected account (B9)", () => {
  beforeEach(async () => {
    await sql`truncate integration_accounts cascade`;
    for (const userId of [owner, stranger]) {
      await linkGithubAccount(userId, "sim-github-7001");
      await setRepositoryAccess(deps({ userId }), { fullName: notes, access: "write" });
    }
  });

  it("keeps grants when the same GitHub account connects again", async () => {
    await linkGithubAccount(owner, "sim-github-7001");
    expect(await chosenAccess(owner)).toEqual(["write", "none"]);
  });

  it("drops grants when a different GitHub account connects", async () => {
    await linkGithubAccount(owner, "sim-github-8002");
    expect(await chosenAccess(owner)).toEqual(["none", "none"]);
    expect(await chosenAccess(stranger)).toEqual(["write", "none"]);
  });

  it("drops grants when GitHub is disconnected, and only the owner's", async () => {
    await withOwner(sql, owner, (tx) => tx`delete from integration_accounts`);
    expect(await chosenAccess(owner)).toEqual(["none", "none"]);
    expect(await chosenAccess(stranger)).toEqual(["write", "none"]);
  });
});
