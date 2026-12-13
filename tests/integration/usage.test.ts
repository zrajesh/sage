import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listRunSteps, recordModelStep, usageTotals } from "@/server/modules/usage/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const runId = uuidv7();

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "6001"],
    [stranger, "6002"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${github}, ${`sim-${github}`})`,
    );
  }
  await withOwner(sql, owner, async (tx) => {
    await tx`insert into agent_runs (id, user_id) values (${runId}, ${owner})`;
    for (let sequence = 1; sequence <= 5; sequence += 1) {
      await recordModelStep(tx, {
        userId: owner,
        runId,
        sequence,
        routeKey: "groq-large",
        tier: "standard",
        inputTokens: 100,
        outputTokens: 20,
        latencyMs: 300,
        status: "ok",
      });
    }
  });
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("usage and traces", () => {
  it("pages through a run's steps with a cursor and no overlap", async () => {
    const first = await withOwner(sql, owner, (tx) =>
      listRunSteps(tx, { runId, limit: 2, position: undefined }),
    );
    const { items: firstItems, nextCursor: firstCursor } = first;
    expect(firstItems.map(({ sequence }) => sequence)).toEqual([1, 2]);
    expect(firstCursor).not.toBeNull();
    const second = await withOwner(sql, owner, (tx) =>
      listRunSteps(tx, { runId, limit: 10, position: { sequence: 2 } }),
    );
    const { items: secondItems, nextCursor: secondCursor } = second;
    expect(secondItems.map(({ sequence }) => sequence)).toEqual([3, 4, 5]);
    expect(secondCursor).toBeNull();
  });

  it("sums usage for the owner", async () => {
    const totals = await withOwner(sql, owner, (tx) => usageTotals(tx, new Date("2000-01-01")));
    expect(totals).toEqual({ requests: 5, inputTokens: 500, outputTokens: 100 });
  });

  it("shows another owner nothing", async () => {
    expect(
      await withOwner(sql, stranger, (tx) =>
        listRunSteps(tx, { runId, limit: 10, position: undefined }),
      ),
    ).toEqual({ items: [], nextCursor: null });
    expect(await withOwner(sql, stranger, (tx) => usageTotals(tx, new Date("2000-01-01")))).toEqual(
      { requests: 0, inputTokens: 0, outputTokens: 0 },
    );
  });

  it("rejects a duplicate step sequence so a retried write cannot double count", async () => {
    await expect(
      withOwner(sql, owner, (tx) =>
        recordModelStep(tx, {
          userId: owner,
          runId,
          sequence: 1,
          routeKey: "r",
          tier: "standard",
          inputTokens: 1,
          outputTokens: 1,
          latencyMs: 1,
          status: "ok",
        }),
      ),
    ).rejects.toThrow(/agent_steps_run_sequence/);
  });
});

describe("run intent (AGT-1)", () => {
  it("stores a chat reply's classified intent and refuses an unknown one", async () => {
    const { recordRunSummary } = await import("@/server/modules/usage/service");
    const id = uuidv7();
    const base = {
      ...{ runId: id, userId: owner, conversationId: undefined, errorCode: null, model: null },
      // Backdated well past the run list test below, so this run can never sort ahead of its runs.
      latencyMs: 60_000,
    };
    await withOwner(sql, owner, (tx) =>
      recordRunSummary(tx, { ...base, status: "completed", intent: "planning" }),
    );
    const rows = await withOwner(
      sql,
      owner,
      (tx) => tx<{ intent: string | null }[]>`select intent from agent_runs where id = ${id}`,
    );
    expect(rows).toEqual([{ intent: "planning" }]);
    await expect(
      withOwner(
        sql,
        owner,
        (tx) => tx`update agent_runs set intent = 'chit-chat' where id = ${id}`,
      ),
    ).rejects.toThrow(/agent_runs_intent_check/);
  });
});

describe("run list", () => {
  it("lists the owner's runs newest first with token totals, pages, filters errors, hides strangers", async () => {
    const { recordRunSummary } = await import("@/server/modules/usage/service");
    const { listRuns } = await import("@/server/modules/usage/run-list");
    const conversationId = undefined;
    await withOwner(sql, owner, async (tx) => {
      await recordRunSummary(tx, {
        userId: owner,
        conversationId,
        status: "completed",
        errorCode: null,
        model: { routeKey: "groq-large", tier: "standard", inputTokens: 5, outputTokens: 7 },
        // Both runs end in this transaction; the longer reply started earlier, so the order is
        // fixed instead of falling to the random bits of two ids made in the same millisecond.
        latencyMs: 5000,
      });
      await recordRunSummary(tx, {
        userId: owner,
        conversationId,
        status: "failed",
        errorCode: "failed",
        model: null,
        latencyMs: 0,
      });
    });
    const first = await withOwner(sql, owner, (tx) =>
      listRuns(tx, { limit: 2, position: undefined, filter: "all" }),
    );
    const { items: firstItems, nextCursor } = first;
    expect(firstItems).toHaveLength(2);
    expect(firstItems[0]?.status).toBe("failed");
    expect(nextCursor).not.toBeNull();
    const errorsOnly = await withOwner(sql, owner, (tx) =>
      listRuns(tx, { limit: 10, position: undefined, filter: "errors" }),
    );
    expect(errorsOnly.items.every(({ status }) => status === "failed")).toBe(true);
    const completed = firstItems.concat(
      (
        await withOwner(sql, owner, (tx) =>
          listRuns(tx, { limit: 10, position: undefined, filter: "all" }),
        )
      ).items,
    );
    expect(
      completed.some(({ inputTokens, outputTokens }) => inputTokens + outputTokens === 12),
    ).toBe(true);
    const other = await withOwner(sql, stranger, (tx) =>
      listRuns(tx, { limit: 10, position: undefined, filter: "all" }),
    );
    expect(other.items).toHaveLength(0);
  });
});

describe("running work", () => {
  it("lists only unfinished runs, with their step counts, for Home", async () => {
    const { recordModelStep } = await import("@/server/modules/usage/service");
    const { listRuns } = await import("@/server/modules/usage/run-list");
    const running = uuidv7();
    const waiting = uuidv7();
    await withOwner(sql, owner, async (tx) => {
      await tx`insert into agent_runs (id, user_id, status) values
        (${running}, ${owner}, 'running'), (${waiting}, ${owner}, 'awaiting_quota')`;
      await recordModelStep(tx, {
        userId: owner,
        runId: running,
        sequence: 1,
        routeKey: "groq-large",
        tier: "standard",
        inputTokens: 3,
        outputTokens: 4,
        latencyMs: 5,
        status: "ok",
      });
    });
    const { items } = await withOwner(sql, owner, (tx) =>
      listRuns(tx, { limit: 10, position: undefined, filter: "running" }),
    );
    // The run made in setup was never finished, so it is still queued.
    expect(items.map(({ id }) => id).sort()).toEqual([runId, running, waiting].sort());
    expect(items.find(({ id }) => id === runId)?.stepCount).toBe(5);
    expect(items.find(({ id }) => id === running)?.stepCount).toBe(1);
    expect(items.find(({ id }) => id === waiting)?.stepCount).toBe(0);
    const other = await withOwner(sql, stranger, (tx) =>
      listRuns(tx, { limit: 10, position: undefined, filter: "running" }),
    );
    expect(other.items).toHaveLength(0);
  });
});
