import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConditionTrigger, CreateAutomationBody } from "@/contracts/automations";
import {
  createAutomation,
  getAutomation,
  listAutomations,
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
const DAY_MS = 86_400_000;
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

const body = (trigger: ConditionTrigger): CreateAutomationBody => ({
  name: "Nudge me",
  trigger,
  action: { type: "create_task", title: `Synthetic nudge ${uuidv7()}` },
  permissions: ["create_tasks"],
});

async function activeAutomation(trigger: ConditionTrigger, user = owner): Promise<string> {
  const id = await as(user, (tx) => createAutomation(tx, { userId: user, body: body(trigger) }));
  await as(user, (tx) => setAutomationStatus(tx, { userId: user, id, status: "active" }));
  return id;
}

const runsOf = (id: string, user = owner) =>
  as(
    user,
    (tx) => tx<{ id: string; scheduled_for: Date }[]>`
      select id, scheduled_for from automation_runs where automation_id = ${id}`,
  );

const plan = (now: Date, user = owner) =>
  as(user, (tx) => planOwner(tx, { userId: user, from: now }));

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, gid] of [
    [owner, "9801"],
    [other, "9802"],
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
      await tx`delete from projects`;
      await tx`delete from agent_runs`;
    });
  }
});
afterAll(async () => {
  await sql.end();
});

describe("condition triggers", () => {
  it("describes the condition, has no run times and estimates at most one run a day", async () => {
    const id = await as(owner, (tx) =>
      createAutomation(tx, {
        userId: owner,
        body: body({ type: "condition", condition: "project_inactive", days: 7 }),
      }),
    );
    const detail = await as(owner, (tx) => getAutomation(tx, { id, now: new Date() }));
    const { schedulePreview, nextRuns, estimate } = detail;
    expect(schedulePreview).toBe(
      "When a project has had no activity for 7 days, checked once a day",
    );
    expect(nextRuns).toEqual([]);
    expect(estimate).toMatchObject({ runsPerMonth: 30, workflowEventsPerMonth: 90 });
    const [listed] = await as(owner, (tx) => listAutomations(tx));
    expect(listed?.schedulePreview).toBe(schedulePreview);
  });

  it("runs an inactive-project automation once a day, and only for the owner's projects", async () => {
    const now = new Date();
    const id = await activeAutomation({
      type: "condition",
      condition: "project_inactive",
      days: 7,
    });
    expect(await runsOf(id)).toHaveLength(0);

    // Another owner's stale project does not count.
    await as(
      other,
      (tx) => tx`insert into projects (id, user_id, name, last_activity_at)
        values (${uuidv7()}, ${other}, 'Other stale', ${new Date(now.getTime() - 30 * DAY_MS)})`,
    );
    // A recently active project and a stale but paused one do not count either.
    await as(owner, async (tx) => {
      await tx`insert into projects (id, user_id, name) values (${uuidv7()}, ${owner}, 'Fresh')`;
      await tx`insert into projects (id, user_id, name, status, last_activity_at)
        values (${uuidv7()}, ${owner}, 'Paused', 'paused', ${new Date(now.getTime() - 30 * DAY_MS)})`;
    });
    expect(await plan(now)).toBe(0);

    await as(
      owner,
      (tx) => tx`insert into projects (id, user_id, name, last_activity_at)
        values (${uuidv7()}, ${owner}, 'Stale', ${new Date(now.getTime() - 8 * DAY_MS)})`,
    );
    expect(await plan(now)).toBe(1);
    expect(await plan(new Date(now.getTime() + 60_000))).toBe(0);
    const runs = await runsOf(id);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.scheduled_for.getTime()).toBe(Math.floor(now.getTime() / DAY_MS) * DAY_MS);

    // The run wakes, still wanted, and carries out its action.
    const result = await as(owner, (tx) =>
      runOccurrence(tx, {
        userId: owner,
        runId: runs[0]?.id ?? "",
        runAction: runAutomationAction,
      }),
    );
    expect(result).toBe("completed");

    expect(await plan(new Date(now.getTime() + DAY_MS))).toBe(1);
  });
});

describe("condition triggers: other conditions", () => {
  it("runs an overdue-task automation only for open tasks due before today", async () => {
    const now = new Date();
    const id = await activeAutomation({ type: "condition", condition: "task_overdue" });
    const yesterday = new Date(now.getTime() - 2 * DAY_MS).toISOString().slice(0, 10);
    await as(
      owner,
      (tx) => tx`insert into tasks (id, user_id, title, status, due_date, completed_at)
        values (${uuidv7()}, ${owner}, 'Done late', 'completed', ${yesterday}, now())`,
    );
    expect(await plan(now)).toBe(0);
    await as(
      owner,
      (tx) => tx`insert into tasks (id, user_id, title, due_date)
        values (${uuidv7()}, ${owner}, 'Late', ${yesterday})`,
    );
    expect(await plan(now)).toBe(1);
    expect(await runsOf(id)).toHaveLength(1);
  });

  it("runs a repeated-failure automation after three failures in a day", async () => {
    const now = new Date();
    const id = await activeAutomation({ type: "condition", condition: "repeated_failure" });
    const dead = () =>
      as(
        owner,
        (tx) => tx`insert into workflow_records (id, user_id, kind, subject_id, status, finished_at)
          values (${uuidv7()}, ${owner}, 'document_indexing', ${uuidv7()}, 'dead', now())`,
      );
    await dead();
    await dead();
    expect(await plan(now)).toBe(0);
    await dead();
    expect(await plan(now)).toBe(1);
    expect(await runsOf(id)).toHaveLength(1);
  });

  it("plans nothing for a paused condition automation", async () => {
    const now = new Date();
    const id = await activeAutomation({ type: "condition", condition: "task_overdue" });
    await as(owner, (tx) => setAutomationStatus(tx, { userId: owner, id, status: "paused" }));
    await as(
      owner,
      (tx) => tx`insert into tasks (id, user_id, title, due_date)
        values (${uuidv7()}, ${owner}, 'Late', ${new Date(now.getTime() - 2 * DAY_MS).toISOString().slice(0, 10)})`,
    );
    expect(await plan(now)).toBe(0);
  });
});
