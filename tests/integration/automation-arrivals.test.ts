import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AutomationTrigger } from "@/contracts/automations";
import {
  createAutomation,
  getAutomation,
  setAutomationStatus,
} from "@/server/modules/automations/manage";
import { reconcileAll } from "@/server/modules/automations/reconcile";
import { runOccurrence } from "@/server/modules/automations/service";
import { setRepositoryAccess } from "@/server/modules/github/service";
import { receiveGithubWebhook } from "@/server/modules/github/webhooks";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedGithubApi } from "@/server/platform/github/simulated-github";
import { signWebhookBody } from "@/server/platform/github/webhook-signature";
import { runAutomationAction } from "@/workflows/automation-run";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const other = uuidv7();
const SECRET = "synthetic-webhook-secret";
const NOTES = "sim-owner/notes-app";
const GITHUB: AutomationTrigger = { type: "event", event: "github_activity" };
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

async function addAutomation(user: string, trigger: AutomationTrigger): Promise<string> {
  const id = await as(user, (tx) =>
    createAutomation(tx, {
      userId: user,
      body: {
        name: "Look at GitHub",
        trigger,
        action: { type: "create_task", title: `Synthetic review ${uuidv7()}` },
        permissions: ["read_github", "create_tasks"],
      },
    }),
  );
  await as(user, (tx) => setAutomationStatus(tx, { userId: user, id, status: "active" }));
  return id;
}

async function deliver(input: { id: string; at: string; title?: string }) {
  // Real deliveries differ in their body; a replayed body is dropped (ADR-131).
  const { id, at, title = `Synthetic pull request ${id}` } = input;
  const body = JSON.stringify({
    action: "opened",
    repository: { full_name: NOTES },
    pull_request: { number: 7, title },
  });
  return await receiveGithubWebhook({
    ...{ db: sql, secret: SECRET, body, signature: signWebhookBody(SECRET, body) },
    ...{ event: "pull_request", deliveryId: id, client: "192.0.2.10", now: new Date(at) },
  });
}

const runsOf = (user: string, id: string) =>
  as(
    user,
    (tx) => tx<{ id: string; scheduled_for: Date; status: string }[]>`
      select id, scheduled_for, status from automation_runs
      where automation_id = ${id} order by scheduled_for`,
  );

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  for (const [id, gid] of [
    [owner, "9831"],
    [other, "9832"],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
  const api = createSimulatedGithubApi();
  const accessToken = () =>
    Promise.resolve({
      status: "ok" as const,
      accessToken: "sim-github-access-1-1",
      credentialId: uuidv7(),
    });
  await setRepositoryAccess(
    { db: sql, userId: owner, api, accessToken },
    { fullName: NOTES, access: "read" },
  );
});
beforeEach(async () => {
  for (const user of [owner, other]) {
    await as(user, async (tx) => {
      await tx`delete from automation_definitions`;
      await tx`delete from workflow_records`;
      await tx`delete from webhook_events`;
    });
  }
  await sql`delete from rate_limit_buckets where bucket like 'webhook:github:%'`;
});
afterAll(async () => {
  for (const user of [owner, other]) {
    await as(user, (tx) => tx`delete from users where id = ${user}`);
  }
  await sql.end();
});

describe("GitHub activity triggers (ADR-116)", () => {
  it("queues one run an hour for the owner of the repository, and runs it", async () => {
    const id = await addAutomation(owner, GITHUB);
    const strangers = await addAutomation(other, GITHUB);
    const schedule = await addAutomation(owner, {
      type: "schedule",
      schedule: { frequency: "daily", time: "08:00" },
    });

    expect(await deliver({ id: "d-1", at: "2026-06-10T09:05:00Z" })).toEqual({
      status: "recorded",
    });
    await deliver({ id: "d-2", at: "2026-06-10T09:40:00Z" });
    await deliver({ id: "d-2", at: "2026-06-10T09:41:00Z" });
    await deliver({ id: "d-3", at: "2026-06-10T10:01:00Z" });

    const runs = await runsOf(owner, id);
    expect(runs.map((run) => run.scheduled_for.toISOString())).toEqual([
      "2026-06-10T09:00:00.000Z",
      "2026-06-10T10:00:00.000Z",
    ]);
    expect(await runsOf(other, strangers)).toEqual([]);
    const scheduleRuns = await runsOf(owner, schedule);
    expect(scheduleRuns.every(({ scheduled_for }) => scheduled_for.getUTCHours() === 8)).toBe(true);

    const [first] = runs;
    const result = await as(owner, (tx) =>
      runOccurrence(tx, { userId: owner, runId: first?.id ?? "", runAction: runAutomationAction }),
    );
    expect(result).toBe("completed");
  });

  it("is never planned ahead, and estimates from the hours with events in 30 days", async () => {
    const id = await addAutomation(owner, GITHUB);
    await reconcileAll(sql, { now: new Date("2026-06-10T08:00:00Z") });
    expect(await runsOf(owner, id)).toEqual([]);

    await deliver({ id: "d-4", at: "2026-06-01T09:05:00Z" });
    await deliver({ id: "d-5", at: "2026-06-01T09:50:00Z" });
    await deliver({ id: "d-6", at: "2026-06-09T15:00:00Z" });
    await deliver({ id: "d-7", at: "2026-04-01T15:00:00Z" });
    const { estimate, nextRuns, schedulePreview } = await as(owner, (tx) =>
      getAutomation(tx, { id, now: new Date("2026-06-10T08:00:00Z") }),
    );
    expect(estimate.runsPerMonth).toBe(2);
    expect(nextRuns).toEqual([]);
    expect(schedulePreview).toMatch(/^When a chosen GitHub repository has a new pull request/);
  });

  it("does not start a paused automation", async () => {
    const id = await addAutomation(owner, GITHUB);
    await as(owner, (tx) => setAutomationStatus(tx, { userId: owner, id, status: "paused" }));
    await deliver({ id: "d-8", at: "2026-06-10T09:05:00Z" });
    expect(await runsOf(owner, id)).toEqual([]);
  });
});
