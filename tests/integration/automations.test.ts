import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreateAutomationBody } from "@/contracts/automations";
import {
  createAutomation,
  deleteAutomation,
  getAutomation,
  listAutomationRuns,
  listAutomations,
  setAutomationStatus,
  testRunAutomation,
  updateAutomation,
} from "@/server/modules/automations/manage";
import { planOwner, runOccurrence } from "@/server/modules/automations/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { runAutomationAction } from "@/workflows/automation-run";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const other = uuidv7();
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

const body = (time = "08:00"): CreateAutomationBody => ({
  name: "Morning review",
  trigger: { type: "schedule", schedule: { frequency: "weekdays", time } },
  action: { type: "create_task", title: `Synthetic review ${uuidv7()}` },
  permissions: ["create_tasks"],
});

const create = (user = owner, input = body()) =>
  as(user, (tx) => createAutomation(tx, { userId: user, body: input }));

const scheduledRuns = (id: string) =>
  as(
    owner,
    (tx) => tx<{ id: string; status: string; outcome_code: string | null }[]>`
      select id, status, outcome_code from automation_runs
      where automation_id = ${id} and reason = 'schedule' order by scheduled_for`,
  );

/** Moves a planned run to the past and wakes it, as the dispatcher would at its time. */
async function wake(runId: string, runAction = runAutomationAction) {
  return await as(owner, (tx) => runOccurrence(tx, { userId: owner, runId, runAction }));
}

const failing = () => Promise.reject(new Error("synthetic failure"));

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, gid] of [
    [owner, "9701"],
    [other, "9702"],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
});
beforeEach(async () => {
  for (const user of [owner, other]) {
    await as(user, (tx) => tx`delete from automation_definitions`);
    await as(user, (tx) => tx`delete from workflow_records`);
  }
});
afterAll(async () => {
  await sql.end();
});

describe("automation management", () => {
  it("creates a draft that plans nothing until activated", async () => {
    const id = await create();
    const detail = await as(owner, (tx) => getAutomation(tx, { id, now: new Date() }));
    expect(detail).toMatchObject({
      status: "draft",
      schedulePreview: "Every weekday at 08:00, your time zone",
      nextRunAt: null,
      lastRun: null,
    });
    expect(detail.nextRuns).toHaveLength(3);
    expect(await scheduledRuns(id)).toHaveLength(0);
  });

  it("estimates runs and background events for a month before activation", async () => {
    const id = await create(owner, {
      ...body(),
      trigger: { type: "schedule", schedule: { frequency: "daily", time: "08:00" } },
    });
    const { estimate } = await as(owner, (tx) => getAutomation(tx, { id, now: new Date() }));
    expect(estimate).toEqual({
      runsPerMonth: 30,
      workflowEventsPerMonth: 90,
      modelTokensPerRun: 0,
    });
  });

  it("plans runs on activation and shows the next one", async () => {
    const id = await create(owner, {
      ...body(),
      trigger: { type: "schedule", schedule: { frequency: "daily", time: "08:00" } },
    });
    await as(owner, (tx) => setAutomationStatus(tx, { userId: owner, id, status: "active" }));
    const runs = await scheduledRuns(id);
    // A 26-hour plan holds one or two daily runs, depending on the time of day.
    expect(runs.length).toBeGreaterThanOrEqual(1);
    const [summary] = await as(owner, (tx) => listAutomations(tx));
    expect(summary).toMatchObject({ id, status: "active" });
    expect(summary?.nextRunAt).toMatch(/T08:00:00/);
    const planned = await as(
      owner,
      (tx) => tx<{ n: number }[]>`
        select count(*)::int as n from workflow_records where kind = 'automation_run'`,
    );
    expect(planned[0]?.n).toBe(runs.length);
  });
});

describe("automation schedule edits", () => {
  it("replans after an edit that moved the time, so the next run shows the new time", async () => {
    const id = await create(owner, {
      ...body(),
      trigger: { type: "schedule", schedule: { frequency: "daily", time: "08:00" } },
    });
    await as(owner, (tx) => setAutomationStatus(tx, { userId: owner, id, status: "active" }));
    const [before] = await scheduledRuns(id);
    expect(before).toBeDefined();
    await as(owner, (tx) =>
      updateAutomation(tx, {
        userId: owner,
        id,
        body: { trigger: { type: "schedule", schedule: { frequency: "daily", time: "09:15" } } },
      }),
    );
    const after = await scheduledRuns(id);
    expect(after.some(({ id: runId }) => runId === before?.id)).toBe(false);
    expect(after.length).toBeGreaterThanOrEqual(1);
    const [summary] = await as(owner, (tx) => listAutomations(tx));
    expect(summary?.nextRunAt).toMatch(/T09:15:00/);
    // The old run's queued work wakes later and finds nothing to do.
    expect(await wake(before?.id ?? "")).toBe("missing");
  });

  it("skips a run whose time left the schedule while it was due", async () => {
    const id = await create(owner, {
      ...body(),
      trigger: { type: "schedule", schedule: { frequency: "daily", time: "08:00" } },
    });
    await as(owner, (tx) => setAutomationStatus(tx, { userId: owner, id, status: "active" }));
    const [before] = await scheduledRuns(id);
    // A run already due is not replanned by an edit; it checks the schedule when it wakes.
    const moved = { type: "schedule", schedule: { frequency: "daily", time: "09:15" } };
    await as(
      owner,
      (tx) => tx`update automation_definitions set trigger = ${tx.json(moved)} where id = ${id}`,
    );
    expect(await wake(before?.id ?? "")).toBe("skipped");
    const after = await scheduledRuns(id);
    expect(after.find(({ id: runId }) => runId === before?.id)?.outcome_code).toBe(
      "schedule_changed",
    );
  });
});

describe("automation failures", () => {
  it("pauses itself after three failed runs in a row, and resuming starts the count again", async () => {
    const id = await create(owner, {
      ...body(),
      trigger: { type: "schedule", schedule: { frequency: "daily", time: "08:00" } },
    });
    await as(owner, (tx) => setAutomationStatus(tx, { userId: owner, id, status: "active" }));
    // Three planned runs: a three-day plan from now.
    await as(owner, (tx) => planOwner(tx, { userId: owner, from: new Date(), hours: 72 }));
    const runs = await scheduledRuns(id);
    expect(runs.length).toBeGreaterThanOrEqual(3);
    const results = [];
    for (const run of runs.slice(0, 3)) {
      results.push(await wake(run.id, failing));
    }
    expect(results).toEqual(["failed", "failed", "failed"]);
    const paused = await as(owner, (tx) => getAutomation(tx, { id, now: new Date() }));
    expect(paused).toMatchObject({
      status: "paused",
      pausedReason: "repeated_failures",
      consecutiveFailures: 3,
      lastRun: { status: "failed" },
    });
    const history = await as(owner, (tx) => listAutomationRuns(tx, id));
    expect(history.filter(({ status }) => status === "failed")).toHaveLength(3);
    expect(history[0]?.outcomeCode).toBe("action_failed");
    await as(owner, (tx) => setAutomationStatus(tx, { userId: owner, id, status: "active" }));
    const resumed = await as(owner, (tx) => getAutomation(tx, { id, now: new Date() }));
    expect(resumed).toMatchObject({ status: "active", pausedReason: null, consecutiveFailures: 0 });
  });

  it("a failed action leaves nothing behind", async () => {
    const title = `Synthetic half-done ${uuidv7()}`;
    const id = await create(owner, {
      ...body(),
      trigger: { type: "schedule", schedule: { frequency: "daily", time: "08:00" } },
      action: { type: "create_task", title },
      permissions: ["create_tasks"],
    });
    await as(owner, (tx) => setAutomationStatus(tx, { userId: owner, id, status: "active" }));
    const [run] = await scheduledRuns(id);
    const halfDone = async (...args: Parameters<typeof runAutomationAction>) => {
      await runAutomationAction(...args);
      throw new Error("synthetic failure after acting");
    };
    expect(await wake(run?.id ?? "", halfDone)).toBe("failed");
    const [row] = await as(
      owner,
      (tx) => tx<{ n: number }[]>`select count(*)::int as n from tasks where title = ${title}`,
    );
    expect(row?.n).toBe(0);
  });
});

describe("automation tests and owners", () => {
  it("tests an automation without acting", async () => {
    const title = `Synthetic test ${uuidv7()}`;
    const id = await create(owner, { ...body(), action: { type: "create_task", title } });
    const result = await as(owner, (tx) => testRunAutomation(tx, { userId: owner, id }));
    expect(result.preview).toBe(`Creates the task “${title}”.`);
    const history = await as(owner, (tx) => listAutomationRuns(tx, id));
    expect(history).toMatchObject([
      { reason: "test", status: "completed", outcomeCode: "test_run" },
    ]);
    const [row] = await as(
      owner,
      (tx) => tx<{ n: number }[]>`select count(*)::int as n from tasks where title = ${title}`,
    );
    expect(row?.n).toBe(0);
  });

  it("keeps each owner's automations to themselves", async () => {
    const theirs = await create(other);
    await expect(
      as(owner, (tx) => getAutomation(tx, { id: theirs, now: new Date() })),
    ).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      as(owner, (tx) => setAutomationStatus(tx, { userId: owner, id: theirs, status: "active" })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(as(owner, (tx) => deleteAutomation(tx, theirs))).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      as(owner, (tx) => testRunAutomation(tx, { userId: owner, id: theirs })),
    ).rejects.toMatchObject({
      status: 404,
    });
    expect(await as(owner, (tx) => listAutomations(tx))).toEqual([]);
  });
});
