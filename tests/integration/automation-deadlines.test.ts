import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventTrigger } from "@/contracts/automations";
import {
  createAutomation,
  getAutomation,
  setAutomationStatus,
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
/** A fixed morning in UTC; the owners have no time zone set, so they plan in UTC. */
const NOW = new Date("2026-06-10T08:00:00Z");
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

async function activeAutomation(trigger: EventTrigger): Promise<string> {
  const id = await as(owner, (tx) =>
    createAutomation(tx, {
      userId: owner,
      body: {
        name: "Deadline nudge",
        trigger,
        action: { type: "create_task", title: `Synthetic deadline ${uuidv7()}` },
        permissions: ["create_tasks"],
      },
    }),
  );
  await as(owner, (tx) => setAutomationStatus(tx, { userId: owner, id, status: "active" }));
  return id;
}

async function addTask(input: { due: string; status?: string; user?: string }): Promise<string> {
  const { due, status = "inbox", user = owner } = input;
  const id = uuidv7();
  await as(
    user,
    (tx) => tx`insert into tasks (id, user_id, title, status, due_date, completed_at)
      values (${id}, ${user}, 'Synthetic task', ${status}, ${due},
        ${status === "completed" ? new Date() : null})`,
  );
  return id;
}

const runsOf = (id: string) =>
  as(
    owner,
    (tx) => tx<{ id: string; scheduled_for: Date; status: string; outcome_code: string | null }[]>`
      select id, scheduled_for, status, outcome_code from automation_runs
      where automation_id = ${id} order by scheduled_for`,
  );

const plan = (now = NOW) => as(owner, (tx) => planOwner(tx, { userId: owner, from: now }));

const wake = (runId: string) =>
  as(owner, (tx) => runOccurrence(tx, { userId: owner, runId, runAction: runAutomationAction }));

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  for (const [id, gid] of [
    [owner, "9811"],
    [other, "9812"],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
});
beforeEach(async () => {
  for (const user of [owner, other]) {
    await as(user, async (tx) => {
      await tx`delete from automation_definitions`;
      await tx`delete from workflow_records`;
      await tx`delete from tasks`;
    });
  }
});
afterAll(async () => {
  await sql.end();
});

describe("task deadline triggers (ADR-114)", () => {
  it("runs once per due day, a lead time before the day ends, only for open own tasks", async () => {
    const id = await activeAutomation({ type: "event", event: "task_deadline", leadMinutes: 60 });
    await addTask({ due: "2026-06-10" });
    await addTask({ due: "2026-06-10" });
    await addTask({ due: "2026-06-11", status: "completed" });
    await addTask({ due: "2026-06-11", user: other });
    // Due on the 12th: its run (23:00 that day) is beyond this plan's 26 hours.
    await addTask({ due: "2026-06-12" });

    expect(await plan()).toBe(1);
    expect(await plan(new Date(NOW.getTime() + 60_000))).toBe(0);
    const runs = await runsOf(id);
    expect(runs.map((run) => run.scheduled_for.toISOString())).toEqual([
      "2026-06-10T23:00:00.000Z",
    ]);
    expect(await wake(runs[0]?.id ?? "")).toBe("completed");
  });

  it("uses the lead time, and estimates one run per due day in the next 30 days", async () => {
    const id = await activeAutomation({ type: "event", event: "task_deadline", leadMinutes: 1440 });
    await addTask({ due: "2026-06-11" });
    await addTask({ due: "2026-06-25" });
    await addTask({ due: "2026-06-25" });
    await addTask({ due: "2026-08-30" });
    expect(await plan()).toBe(1);
    const [run] = await runsOf(id);
    expect(run?.scheduled_for.toISOString()).toBe("2026-06-11T00:00:00.000Z");

    const detail = await as(owner, (tx) => getAutomation(tx, { id, now: NOW }));
    const { schedulePreview, nextRuns, estimate } = detail;
    expect(schedulePreview).toBe("24 hours before an open task's due day ends");
    expect(nextRuns).toEqual([]);
    expect(estimate.runsPerMonth).toBe(2);
  });

  it("skips a run whose task moved or was finished before it woke", async () => {
    const id = await activeAutomation({ type: "event", event: "task_deadline", leadMinutes: 30 });
    const taskId = await addTask({ due: "2026-06-10" });
    expect(await plan()).toBe(1);
    await as(owner, (tx) => tx`update tasks set due_date = '2026-06-15' where id = ${taskId}`);
    const [run] = await runsOf(id);
    expect(await wake(run?.id ?? "")).toBe("skipped");
    expect((await runsOf(id))[0]).toMatchObject({
      status: "skipped",
      outcome_code: "deadline_changed",
    });
  });
});
