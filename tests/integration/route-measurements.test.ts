import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runMigrations } from "@/server/platform/db/migrate";
import {
  EVAL_RETENTION_DAYS,
  finishEvalRun,
  pruneEvalRuns,
  saveScoredCases,
  startEvalRun,
  type ScoredCase,
} from "@/server/platform/llm/eval-store";
import { createPostgresLedger } from "@/server/platform/llm/quota-ledger-postgres";
import {
  createMeasuredRank,
  readHeadroom,
  readLatestMeasurements,
} from "@/server/platform/llm/route-measurements";
import { DEFAULT_ROUTES, type ModelRoute } from "@/server/platform/llm/routes";
import type { ModelRequest } from "@/server/platform/llm/types";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const now = new Date("2031-05-04T09:00:00Z");
const standard: ModelRoute[] = DEFAULT_ROUTES.filter(({ tiers }) => tiers.includes("standard"));
const request: ModelRequest = {
  tier: "standard",
  dataClass: "personal",
  messages: [],
  maxOutputTokens: 100,
};

function scored(
  routeKey: string,
  { count, failed, latencyMs = 500 }: { count: number; failed: number; latencyMs?: number },
): ScoredCase[] {
  return Array.from({ length: count }, (_, index) => ({
    routeKey,
    tier: "standard",
    caseId: `case-${String(index)}`,
    category: index === 0 ? "injection" : "basic",
    isPassed: index >= failed,
    latencyMs,
    tokens: 40,
  }));
}

async function run(
  kind: "recorded" | "smoke",
  cases: ScoredCase[],
  status: "completed" | "failed" = "completed",
) {
  const runId = await startEvalRun(sql, { kind, startedBy: null });
  await saveScoredCases(sql, runId, cases);
  await finishEvalRun(sql, runId, status);
  return runId;
}

const keysOf = (list: readonly ModelRoute[]) => list.map(({ key }) => key);

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
});
beforeEach(async () => {
  await sql`delete from eval_runs`;
  await sql`delete from quota_ledger where window_start = ${new Date("2031-05-04T00:00:00Z")}`;
});
afterAll(async () => {
  await sql`delete from eval_runs`;
  await sql.end();
});

describe("evaluation storage and route measurements", () => {
  it("measures each route from its latest completed live run only", async () => {
    const [first, second] = standard;
    if (first === undefined || second === undefined) throw new Error("two standard routes");
    await run("smoke", scored(first.key, { count: 10, failed: 5 }));
    await run("smoke", scored(first.key, { count: 10, failed: 0, latencyMs: 300 }));
    await run("recorded", scored(first.key, { count: 10, failed: 10 }));
    const cutShort = await startEvalRun(sql, { kind: "smoke", startedBy: null });
    await saveScoredCases(sql, cutShort, scored(first.key, { count: 10, failed: 10 }));
    await run("smoke", scored(second.key, { count: 4, failed: 0, latencyMs: 200 }), "failed");

    const measured = await readLatestMeasurements(sql);
    expect(measured).toEqual([
      {
        routeKey: first.key,
        tier: "standard",
        cases: 10,
        passRate: 1,
        safetyPassRate: 1,
        medianLatencyMs: 300,
      },
    ]);
  });

  it("closes a run once, counts its cases and keeps a case saved twice once", async () => {
    const runId = await startEvalRun(sql, { kind: "smoke", startedBy: null });
    const cases = scored("cloudflare", { count: 3, failed: 0 });
    await saveScoredCases(sql, runId, cases);
    await saveScoredCases(sql, runId, cases);
    expect(await finishEvalRun(sql, runId, "completed")).toBe(true);
    expect(await finishEvalRun(sql, runId, "failed")).toBe(false);
    const [row] = await sql<{ status: string; caseCount: number }[]>`
      select status, case_count as "caseCount" from eval_runs where id = ${runId}`;
    expect(row).toEqual({ status: "completed", caseCount: 3 });
  });

  it("reads today's quota share left per route", async () => {
    const [first] = standard;
    if (first === undefined) throw new Error("a standard route");
    const { key, limits } = first;
    const ledger = createPostgresLedger(sql, () => now);
    const reserved = await ledger.reserve({
      routeKey: key,
      limits,
      estimatedTokens: limits.tokensPerDay / 2,
      priority: "interactive",
    });
    expect("reservation" in reserved).toBe(true);
    const headroom = await readHeadroom(sql, standard, now);
    expect(headroom.get(key)).toBeCloseTo(0.5);
    expect([...headroom.values()].filter((left) => left === 1)).toHaveLength(standard.length - 1);
  });

  it("ranks a measured failing route after the others and only reorders the candidates", async () => {
    const [first, ...rest] = standard;
    if (first === undefined) throw new Error("a standard route");
    await run("smoke", scored(first.key, { count: 10, failed: 1 }));
    const rank = createMeasuredRank({ sql, routes: DEFAULT_ROUTES, now: () => now });
    const ranked = await rank(standard, request);
    expect(keysOf(ranked)).toEqual([...keysOf(rest), first.key]);
  });

  it("keeps the configured order when the database cannot be read", async () => {
    const broken = postgres("postgres://nobody:wrong@127.0.0.1:1/none", {
      max: 1,
      connect_timeout: 1,
    });
    const rank = createMeasuredRank({ sql: broken, routes: DEFAULT_ROUTES, now: () => now });
    expect(keysOf(await rank(standard, request))).toEqual(keysOf(standard));
    await broken.end();
  });
});

describe("evaluation retention", () => {
  it("deletes old evaluation runs but keeps each route's latest measurement", async () => {
    const [first, second] = standard;
    if (first === undefined || second === undefined) throw new Error("two standard routes");
    const old = new Date(now.getTime() - (EVAL_RETENTION_DAYS + 1) * 24 * 60 * 60 * 1000);
    const age = (runId: string, at: Date) =>
      sql`update eval_runs set created_at = ${at} where id = ${runId}`;
    const replaced = await run("smoke", scored(first.key, { count: 4, failed: 4 }));
    const onlyForSecond = await run("smoke", scored(second.key, { count: 4, failed: 0 }));
    const recorded = await run("recorded", scored(first.key, { count: 2, failed: 0 }));
    const failed = await run("smoke", scored(second.key, { count: 2, failed: 0 }), "failed");
    const newest = await run("smoke", scored(first.key, { count: 4, failed: 0 }));
    for (const [index, runId] of [replaced, onlyForSecond, recorded, failed].entries()) {
      await age(runId, new Date(old.getTime() + index));
    }
    await age(newest, now);
    const before = await readLatestMeasurements(sql);

    expect(await pruneEvalRuns(sql, now)).toBe(3);
    const kept = await sql<{ id: string }[]>`select id from eval_runs order by created_at`;
    expect(kept.map(({ id }) => id)).toEqual([onlyForSecond, newest]);
    const [{ results } = { results: -1 }] = await sql<{ results: number }[]>`
      select count(*)::int as results from eval_results`;
    expect(results).toBe(8);
    expect(await readLatestMeasurements(sql)).toEqual(before);
    expect(await pruneEvalRuns(sql, now)).toBe(0);
  });

  it("keeps evaluation runs younger than the retention period", async () => {
    const [first] = standard;
    if (first === undefined) throw new Error("a standard route");
    await run("smoke", scored(first.key, { count: 2, failed: 2 }));
    await run("smoke", scored(first.key, { count: 2, failed: 0 }));
    await run("recorded", scored(first.key, { count: 2, failed: 0 }));
    expect(await pruneEvalRuns(sql, new Date())).toBe(0);
  });
});
