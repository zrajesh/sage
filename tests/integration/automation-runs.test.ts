import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { reconcileAll } from "@/server/modules/automations/reconcile";
import { planOwner } from "@/server/modules/automations/service";
import { dispatchDue, type WorkflowHandler } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { runAutomation } from "@/workflows/automation-run";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const other = uuidv7();
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

const idle: WorkflowHandler = () => Promise.resolve();
const dispatch = () =>
  dispatchDue(sql, {
    handlers: {
      memory_extraction: idle,
      document_indexing: idle,
      automation_run: runAutomation,
      notification_delivery: idle,
      agent_run: idle,
      research_run: idle,
      briefing: idle,
      shopping_run: idle,
      price_check: idle,
      suggestion_scan: idle,
      evaluation_run: idle,
      conversation_summary: idle,
    },
  });

/** "HH:MM" in UTC, `minutes` from now. At 150 the next 26 hours hold exactly one daily run. */
function wallTime(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString().slice(11, 16);
}

async function addAutomation(
  user: string,
  input: { time: string; status?: string; title?: string },
): Promise<string> {
  const { time, status = "active", title = "Weekly review" } = input;
  const id = uuidv7();
  const trigger = { type: "schedule", schedule: { frequency: "daily", time } };
  const action = { type: "create_task", title };
  await as(
    user,
    (tx) => tx`
      insert into automation_definitions (id, user_id, name, status, trigger, action, permissions)
      values (${id}, ${user}, 'Synthetic', ${status}, ${tx.json(trigger)}, ${tx.json(action)},
              ${tx.json(["create_tasks"])})`,
  );
  return id;
}

type Run = { id: string; status: string; outcome_code: string | null; result_id: string | null };

const runsOf = (user: string, automationId: string) =>
  as(
    user,
    (tx) => tx<Run[]>`
      select id, status, outcome_code, result_id from automation_runs
      where automation_id = ${automationId} order by scheduled_for`,
  );

const taskCount = async (user: string, title: string) => {
  const [row] = await as(
    user,
    (tx) => tx<{ n: number }[]>`select count(*)::int as n from tasks where title = ${title}`,
  );
  return row?.n ?? 0;
};

/** Plans from an hour ago, so a run 30 minutes ago is planned and due now. */
const planPast = (user: string) =>
  as(user, (tx) =>
    planOwner(tx, { userId: user, from: new Date(Date.now() - 3_600_000), hours: 2 }),
  );

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, gid] of [
    [owner, "9601"],
    [other, "9602"],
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
    await as(user, (tx) => tx`delete from tasks`);
  }
});
afterAll(async () => {
  await sql.end();
});

describe("daily reconciler", () => {
  it("plans each occurrence once however often it runs", async () => {
    const automation = await addAutomation(owner, { time: wallTime(150) });
    const first = await reconcileAll(sql);
    const second = await reconcileAll(sql);
    expect(first.planned).toBe(1);
    expect(second.planned).toBe(0);
    const runs = await runsOf(owner, automation);
    expect(runs.map(({ status }) => status)).toEqual(["scheduled"]);
    const records = await as(
      owner,
      (tx) => tx<{ n: number }[]>`
        select count(*)::int as n from workflow_records where kind = 'automation_run'`,
    );
    expect(records[0]?.n).toBe(1);
  });

  it("plans only active automations, each under its own owner", async () => {
    await addAutomation(owner, { time: wallTime(150), status: "draft" });
    await addAutomation(owner, { time: wallTime(150), status: "paused" });
    const theirs = await addAutomation(other, { time: wallTime(150) });
    const { owners, planned } = await reconcileAll(sql);
    expect({ owners, planned }).toEqual({ owners: 1, planned: 1 });
    expect(await runsOf(other, theirs)).toHaveLength(1);
    const seenByOwner = await as(
      owner,
      (tx) => tx<{ n: number }[]>`select count(*)::int as n from automation_runs`,
    );
    expect(seenByOwner[0]?.n).toBe(0);
  });

  it("shows the reconciler nothing but active automations, read only", async () => {
    const draft = await addAutomation(owner, { time: wallTime(150), status: "draft" });
    const active = await addAutomation(owner, { time: wallTime(150) });
    const seen = await sql.begin(async (tx) => {
      await tx`select set_config('app.reconciler', 'on', true)`;
      return await tx<{ id: string }[]>`select id from automation_definitions`;
    });
    expect(seen.map(({ id }) => id)).toEqual([active]);
    expect(seen.map(({ id }) => id)).not.toContain(draft);
    const updated = await sql.begin(async (tx) => {
      await tx`select set_config('app.reconciler', 'on', true)`;
      return await tx`update automation_definitions set name = 'x' returning id`;
    });
    expect(updated).toHaveLength(0);
  });
});

describe("automation run", () => {
  it("acts once when due, and a second dispatch does nothing", async () => {
    const title = `Synthetic review ${uuidv7()}`;
    const automation = await addAutomation(owner, { time: wallTime(-30), title });
    expect(await planPast(owner)).toBe(1);
    await dispatch();
    await dispatch();
    const [run] = await runsOf(owner, automation);
    expect(run).toMatchObject({ status: "completed", outcome_code: null });
    expect(run?.result_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await taskCount(owner, title)).toBe(1);
  });

  it("does not run before its time", async () => {
    const title = `Synthetic later ${uuidv7()}`;
    const automation = await addAutomation(owner, { time: wallTime(150), title });
    await reconcileAll(sql);
    await dispatch();
    expect((await runsOf(owner, automation))[0]?.status).toBe("scheduled");
    expect(await taskCount(owner, title)).toBe(0);
  });

  it("is skipped when the automation was paused after planning", async () => {
    const title = `Synthetic paused ${uuidv7()}`;
    const automation = await addAutomation(owner, { time: wallTime(-30), title });
    await planPast(owner);
    await as(
      owner,
      (tx) => tx`update automation_definitions set status = 'paused' where id = ${automation}`,
    );
    await dispatch();
    const [run] = await runsOf(owner, automation);
    expect(run).toMatchObject({ status: "skipped", outcome_code: "automation_not_active" });
    expect(await taskCount(owner, title)).toBe(0);
  });

  it("is skipped when the schedule no longer has its time", async () => {
    const title = `Synthetic moved ${uuidv7()}`;
    const automation = await addAutomation(owner, { time: wallTime(-30), title });
    await planPast(owner);
    const moved = { type: "schedule", schedule: { frequency: "daily", time: wallTime(-120) } };
    await as(
      owner,
      (tx) => tx`
        update automation_definitions set trigger = ${tx.json(moved)} where id = ${automation}`,
    );
    await dispatch();
    const [run] = await runsOf(owner, automation);
    expect(run).toMatchObject({ status: "skipped", outcome_code: "schedule_changed" });
    expect(await taskCount(owner, title)).toBe(0);
  });

  it("follows the owner's time zone", async () => {
    await as(
      owner,
      (tx) => tx`
        insert into user_profiles (user_id, display_name, time_zone)
        values (${owner}, 'Sim', 'Asia/Kolkata')
        on conflict (user_id) do update set time_zone = 'Asia/Kolkata'`,
    );
    const automation = await addAutomation(owner, { time: "09:00" });
    await reconcileAll(sql, { now: new Date("2027-03-01T00:00:00Z"), hours: 24 });
    const [row] = await as(
      owner,
      (tx) => tx<{ at: Date }[]>`
        select scheduled_for as at from automation_runs where automation_id = ${automation}`,
    );
    expect(row?.at.toISOString()).toBe("2027-03-01T03:30:00.000Z");
    await as(owner, (tx) => tx`delete from user_profiles`);
  });
});
