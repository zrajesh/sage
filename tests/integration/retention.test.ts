/**
 * Daily retention clean-up (task 9.8, B3; architecture 03 section 5; ADR-161). Real Postgres, run as
 * the app role under row-level security. Synthetic rows only, aged by setting their times.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { pruneOperationalData } from "@/server/platform/db/retention";
import { parseRunState } from "@/server/modules/usage/run-state-schema";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const other = uuidv7();
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);
const days = (count: number) => `${count} days`;

async function seed(user: string): Promise<void> {
  await as(user, async (tx) => {
    await tx`
      insert into idempotency_keys (user_id, key, request_hash, expires_at) values
        (${user}, 'expired', 'h', now() - interval '1 hour'),
        (${user}, 'live', 'h', now() + interval '1 hour')`;
    const record = (status: string, age: string, name: string) => tx`
      insert into workflow_records (id, user_id, kind, subject_id, status, finished_at, input)
      values (${uuidv7()}, ${user}, 'memory_extraction', ${uuidv7()}, ${status},
        case when ${status} = 'queued' then null else now() - ${age}::interval end,
        ${tx.json({ name })})`;
    await record("succeeded", days(31), "old-done");
    await record("succeeded", days(29), "recent-done");
    await record("dead", days(31), "dead-kept");
    await record("dead", days(91), "old-dead");
    await record("queued", days(0), "queued");
  });
}

/** Per-call usage records: route, tier, input and output tokens, time. */
const usage = (user: string, rows: [string, string, number, number, string][]) =>
  as(user, async (tx) => {
    for (const [routeKey, tier, input, output, at] of rows) {
      await tx`
        insert into usage_records
          (id, user_id, run_id, route_key, tier, input_tokens, output_tokens, latency_ms, created_at)
        values (${uuidv7()}, ${user}, ${uuidv7()}, ${routeKey}, ${tier}, ${input}, ${output}, 120, ${at})`;
    }
  });
type Row = {
  route_key: string;
  tier: string;
  input_tokens: number;
  output_tokens: number;
  run_id: string | null;
  latency_ms: number | null;
  is_daily_total: boolean;
  created_at: Date;
};
const rowsOf = (user: string) =>
  as(
    user,
    (tx) => tx<Row[]>`
      select route_key, tier, input_tokens, output_tokens, run_id, latency_ms, is_daily_total,
        created_at
      from usage_records order by created_at, route_key, tier`,
  );

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, gid] of [
    [owner, "9621"],
    [other, "9622"],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("retention clean-up", () => {
  it("removes only rows past their retention, for every owner", async () => {
    await seed(owner);
    await seed(other);
    const bucket = `retention-test:${uuidv7()}`;
    await sql`insert into rate_limit_buckets (bucket, window_start, count) values
      (${bucket}, now() - interval '2 days', 3), (${bucket}, now(), 1)`;

    const summary = await pruneOperationalData(sql, new Date());
    expect(summary).toMatchObject({ idempotencyKeys: 2, workflowRecords: 4 });
    expect(summary.rateLimitWindows).toBeGreaterThanOrEqual(1);

    const windows = await sql`select count from rate_limit_buckets where bucket = ${bucket}`;
    expect(windows).toEqual([{ count: 1 }]);
    const keys = await as(owner, (tx) => tx`select key from idempotency_keys order by key`);
    expect(keys).toEqual([{ key: "live" }]);
    const records = await as(
      owner,
      (tx) => tx<{ name: string }[]>`select input->>'name' as name from workflow_records`,
    );
    expect(records.map(({ name }) => name).sort()).toEqual(["dead-kept", "queued", "recent-done"]);

    // A second pass finds nothing more.
    expect(await pruneOperationalData(sql, new Date())).toMatchObject({
      idempotencyKeys: 0,
      workflowRecords: 0,
    });
  });

  it("folds usage records older than 90 days into one daily total per route and tier", async () => {
    const now = new Date("2026-12-20T12:00:00Z");
    await usage(owner, [
      ["sim:a", "standard", 100, 10, "2026-09-10T00:30:00Z"],
      ["sim:a", "standard", 200, 20, "2026-09-10T23:59:00Z"],
      ["sim:a", "light", 5, 1, "2026-09-10T08:00:00Z"],
      ["sim:b", "standard", 7, 3, "2026-09-11T08:00:00Z"],
      // Less than 90 whole days old: kept call by call.
      ["sim:a", "standard", 50, 5, "2026-09-21T08:00:00Z"],
    ]);
    await usage(other, [["sim:a", "standard", 1000, 100, "2026-09-10T09:00:00Z"]]);

    const summary = await pruneOperationalData(sql, now);
    expect(summary.usageRecords).toBe(5);

    const owned = await rowsOf(owner);
    expect(
      owned.map(({ route_key, tier, input_tokens, output_tokens, is_daily_total, created_at }) => [
        route_key,
        tier,
        input_tokens,
        output_tokens,
        is_daily_total,
        created_at.toISOString(),
      ]),
    ).toEqual([
      ["sim:a", "light", 5, 1, true, "2026-09-10T00:00:00.000Z"],
      ["sim:a", "standard", 300, 30, true, "2026-09-10T00:00:00.000Z"],
      ["sim:b", "standard", 7, 3, true, "2026-09-11T00:00:00.000Z"],
      ["sim:a", "standard", 50, 5, false, "2026-09-21T08:00:00.000Z"],
    ]);
    const totals = owned.filter(({ is_daily_total }) => is_daily_total);
    expect(totals.every(({ run_id, latency_ms }) => run_id === null && latency_ms === null)).toBe(
      true,
    );
    const others = await rowsOf(other);
    expect(
      others.map(({ input_tokens, is_daily_total }) => [input_tokens, is_daily_total]),
    ).toEqual([[1000, true]]);

    // Request counts stay exact: the totals stand for the calls they replaced.
    const [{ calls } = { calls: 0 }] = await as(
      owner,
      (tx) => tx<{ calls: number }[]>`select sum(call_count)::int as calls from usage_records`,
    );
    expect(calls).toBe(5);

    // Daily totals are never folded again.
    expect((await pruneOperationalData(sql, now)).usageRecords).toBe(0);
    expect(await rowsOf(owner)).toHaveLength(4);
  });
});

/** A synthetic finished-run checkpoint with messages, a pending call and metadata. */
const runState = (runId: string, user: string) => ({
  runId,
  userId: user,
  messages: [
    { role: "user", content: "synthetic question" },
    { role: "assistant", content: "synthetic answer" },
  ],
  iteration: 2,
  toolCallCount: 1,
  isTainted: false,
  explicitRequest: false,
  pending: [{ id: "call-1", name: "sim.tool", arguments: {} }],
  callCounts: { "sim.tool": 1 },
  summaries: [{ toolId: "sim.tool", status: "ok" }],
  revisions: [{ iteration: 1, toolId: "sim.tool", status: "error", notRun: [] }],
  elapsedMs: 1200,
  profile: "research",
});
type Run = { status: string; age: number; parent?: string; record?: [string, number] };
const insertRun = (user: string, run: Run) =>
  as(user, async (tx) => {
    const id = uuidv7();
    const { status, age, parent, record } = run;
    await tx`
      insert into agent_runs (id, user_id, parent_run_id, delegation_key, status, driver, state,
        created_at, updated_at)
      values (${id}, ${user}, ${parent ?? null}, ${parent === undefined ? null : id}, ${status},
        'workflow', ${tx.json(runState(id, user))}, now() - ${days(age + 1)}::interval,
        now() - ${days(age)}::interval)`;
    if (record !== undefined) {
      const [recordStatus, finishedAge] = record;
      await tx`
        insert into workflow_records (id, user_id, kind, subject_id, status, finished_at)
        values (${uuidv7()}, ${user}, 'agent_run', ${id}, ${recordStatus},
          now() - ${days(finishedAge)}::interval)`;
    }
    return id;
  });

describe("run state retention", () => {
  it("clears finished runs' messages after 30 days, sparing runs that can still go on", async () => {
    const done = await insertRun(owner, { status: "completed", age: 40 });
    const recent = await insertRun(owner, { status: "completed", age: 20 });
    const running = await insertRun(owner, { status: "running", age: 40 });
    const retryable = await insertRun(owner, { status: "failed", age: 40, record: ["dead", 40] });
    const finishedWork = await insertRun(owner, {
      status: "completed",
      age: 40,
      record: ["succeeded", 10],
    });
    const childOfRetryable = await insertRun(owner, {
      status: "completed",
      age: 40,
      parent: retryable,
    });
    const childOfDone = await insertRun(owner, { status: "completed", age: 40, parent: done });
    const othersRun = await insertRun(other, { status: "cancelled", age: 40 });
    type Stored = { id: string; state: unknown; updated_at: Date };
    const read = (user: string) =>
      as(user, (tx) => tx<Stored[]>`select id, state, updated_at from agent_runs`);
    const before = new Map((await read(owner)).map(({ id, updated_at }) => [id, updated_at]));

    expect((await pruneOperationalData(sql, new Date())).runStates).toBe(4);

    const after = new Map((await read(owner)).map((row) => [row.id, row]));
    const trimmed = [done, finishedWork, childOfDone];
    const kept = [recent, running, retryable, childOfRetryable];
    for (const id of trimmed) {
      const parsed = parseRunState(after.get(id)?.state);
      expect(parsed).toMatchObject({
        messages: [],
        pending: [],
        profile: "research",
        iteration: 2,
      });
      expect(parsed?.revisions).toHaveLength(1);
    }
    for (const id of kept) {
      expect(parseRunState(after.get(id)?.state)?.messages).toHaveLength(2);
    }
    // Run duration is worked out from updated_at, so trimming leaves it.
    for (const [id, updatedAt] of before) {
      expect(after.get(id)?.updated_at).toEqual(updatedAt);
    }
    const [{ id: theirs, state: theirState } = { id: "", state: null }] = await read(other);
    expect(theirs).toBe(othersRun);
    expect(parseRunState(theirState)?.messages).toEqual([]);

    expect((await pruneOperationalData(sql, new Date())).runStates).toBe(0);
  });
});

describe("audit log retention", () => {
  it("removes audit logs after a year, and the table refuses any newer delete", async () => {
    const audit = (user: string, name: string, age: number) =>
      as(
        user,
        (tx) => tx`
          insert into audit_logs (id, user_id, actor, action, target, created_at)
          values (${uuidv7()}, ${user}, 'owner', 'sim.action', ${name},
            now() - ${days(age)}::interval)`,
      );
    await audit(owner, "old", 400);
    await audit(owner, "kept", 300);
    await audit(other, "theirs-old", 400);
    const targets = (user: string) =>
      as(user, (tx) => tx<{ target: string }[]>`select target from audit_logs order by target`);

    expect((await pruneOperationalData(sql, new Date())).auditLogs).toBe(2);
    expect(await targets(owner)).toEqual([{ target: "kept" }]);
    expect(await targets(other)).toEqual([]);

    // Append-only within the year, even for the owner's own rows.
    const removed = await as(owner, (tx) => tx`delete from audit_logs returning id`);
    expect(removed).toHaveLength(0);
    expect(await targets(owner)).toEqual([{ target: "kept" }]);
  });
});
