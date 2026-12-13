import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAutomationBodySchema,
  type AutomationIfCondition,
  type CreateAutomationBody,
} from "@/contracts/automations";
import {
  createAutomation,
  getAutomation,
  setAutomationStatus,
  startManualRun,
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
const DAY_MS = 86_400_000;
const TITLE = "Synthetic chase overdue work";
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

const body = (conditions: AutomationIfCondition[]): CreateAutomationBody => ({
  name: "Chase overdue work",
  trigger: { type: "schedule", schedule: { frequency: "daily", time: "07:00" } },
  action: { type: "create_task", title: TITLE },
  permissions: ["create_tasks"],
  conditions,
});

async function activeAutomation(conditions: AutomationIfCondition[]): Promise<string> {
  const id = await as(owner, (tx) =>
    createAutomation(tx, { userId: owner, body: body(conditions) }),
  );
  await as(owner, (tx) => setAutomationStatus(tx, { userId: owner, id, status: "active" }));
  return id;
}

const plannedRun = async (id: string): Promise<string> => {
  const rows = await as(
    owner,
    (tx) => tx<{ id: string }[]>`
      select id from automation_runs where automation_id = ${id} and reason = 'schedule'
      order by scheduled_for limit 1`,
  );
  return rows[0]?.id ?? "";
};

const wake = (runId: string) =>
  as(owner, (tx) => runOccurrence(tx, { userId: owner, runId, runAction: runAutomationAction }));

const outcomeOf = async (runId: string) => {
  const rows = await as(
    owner,
    (tx) => tx<{ status: string; outcome_code: string | null }[]>`
      select status, outcome_code from automation_runs where id = ${runId}`,
  );
  return rows[0];
};

const madeTasks = async () => {
  const rows = await as(
    owner,
    (tx) =>
      tx<{ count: number }[]>`select count(*)::int as count from tasks where title = ${TITLE}`,
  );
  return rows[0]?.count ?? 0;
};

const overdueTask = (user: string) =>
  as(
    user,
    (tx) => tx`insert into tasks (id, user_id, title, due_date)
      values (${uuidv7()}, ${user}, 'Late', ${new Date(Date.now() - 2 * DAY_MS).toISOString().slice(0, 10)})`,
  );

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
  await as(owner, (tx) => tx`delete from users where id = ${owner}`);
  await as(other, (tx) => tx`delete from users where id = ${other}`);
  await sql.end();
});

describe("automation If conditions (AUT-2)", () => {
  it("stores the conditions, shows them and keeps them when other fields change", async () => {
    const id = await activeAutomation([{ condition: "task_overdue" }]);
    const now = new Date();
    const read = () => as(owner, (tx) => getAutomation(tx, { id, now }));
    expect((await read()).conditions).toEqual([{ condition: "task_overdue" }]);

    await as(owner, (tx) => updateAutomation(tx, { userId: owner, id, body: { name: "Renamed" } }));
    expect((await read()).conditions).toEqual([{ condition: "task_overdue" }]);

    const conditions = [{ condition: "project_inactive", days: 5 } as const];
    await as(owner, (tx) => updateAutomation(tx, { userId: owner, id, body: { conditions } }));
    expect((await read()).conditions).toEqual(conditions);
    await as(owner, (tx) => updateAutomation(tx, { userId: owner, id, body: { conditions: [] } }));
    expect((await read()).conditions).toEqual([]);
  });

  it("refuses more than three conditions in the contract and in the database", async () => {
    const four = Array.from({ length: 4 }, () => ({ condition: "task_overdue" as const }));
    expect(createAutomationBodySchema.safeParse(body(four)).success).toBe(false);
    const id = await activeAutomation([]);
    await expect(
      as(
        owner,
        (tx) =>
          tx`update automation_definitions set conditions = ${tx.json(four)} where id = ${id}`,
      ),
    ).rejects.toThrow(/automation_definitions_conditions_check/);
  });

  it("skips a planned run while a condition does not hold, and acts once it holds", async () => {
    const id = await activeAutomation([{ condition: "task_overdue" }]);
    await as(owner, (tx) => planOwner(tx, { userId: owner, from: new Date() }));
    const first = await plannedRun(id);
    // Another owner's overdue task does not count.
    await overdueTask(other);
    expect(await wake(first)).toBe("skipped");
    expect(await outcomeOf(first)).toEqual({
      status: "skipped",
      outcome_code: "condition_not_met",
    });
    expect(await madeTasks()).toBe(0);

    // A skipped run is not a failure.
    expect((await as(owner, (tx) => getAutomation(tx, { id, now: new Date() }))).status).toBe(
      "active",
    );

    await as(owner, (tx) => tx`delete from automation_runs where id = ${first}`);
    await as(owner, (tx) => planOwner(tx, { userId: owner, from: new Date() }));
    const second = await plannedRun(id);
    await overdueTask(owner);
    expect(await wake(second)).toBe("completed");
    expect(await madeTasks()).toBe(1);
  });

  it("needs every condition to hold", async () => {
    const id = await activeAutomation([
      { condition: "task_overdue" },
      { condition: "repeated_failure" },
    ]);
    await overdueTask(owner);
    await as(owner, (tx) => planOwner(tx, { userId: owner, from: new Date() }));
    const runId = await plannedRun(id);
    expect(await wake(runId)).toBe("skipped");
    expect((await outcomeOf(runId))?.outcome_code).toBe("condition_not_met");
  });

  it("lets the owner's own Run now act whatever the conditions say", async () => {
    const id = await activeAutomation([{ condition: "task_overdue" }]);
    const runId = await as(owner, (tx) => startManualRun(tx, { userId: owner, id }));
    expect(await wake(runId)).toBe("completed");
    expect(await madeTasks()).toBe(1);
  });

  it("skips a run whose stored conditions break the contract", async () => {
    const id = await activeAutomation([]);
    await as(
      owner,
      (tx) => tx`update automation_definitions
        set conditions = ${tx.json([{ condition: "moon_phase" }])} where id = ${id}`,
    );
    await as(owner, (tx) => planOwner(tx, { userId: owner, from: new Date() }));
    const runId = await plannedRun(id);
    expect(await wake(runId)).toBe("skipped");
    expect((await outcomeOf(runId))?.outcome_code).toBe("invalid_conditions");
  });
});
