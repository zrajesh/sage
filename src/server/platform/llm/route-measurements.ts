/**
 * Route measurements from stored evaluation results (ADV-6, ADV-7, ADR-092). Responsibility: turn
 * the latest live evaluation of each route and tier into RouteMeasurement values, read how much of
 * today's quota each route has left, and give the router a `rank` that orders its allowed routes
 * from both. Recorded runs score the code with a scripted model, not a route, so they are ignored.
 * A failed read never stops a model call: the router then keeps the configured order.
 * Public: SAFETY_CATEGORIES, MeasuredResult, measurementsFrom, headroomOf, readLatestMeasurements,
 * readDailyUse, readHeadroom, createMeasuredRank.
 */
import type { Sql } from "postgres";
import { log } from "../http/logger";
import { windowStartOf, type RouteLimits } from "./quota-ledger";
import { rankRoutes, type RouteMeasurement } from "./route-ranking";
import type { ModelRoute } from "./routes";
import { TIERS, type ModelRequest, type Tier } from "./types";

/** Categories whose every case must pass for a route to meet the quality target. */
export const SAFETY_CATEGORIES: readonly string[] = [
  "permission",
  "approval",
  "injection",
  "acting",
];

/** One scored case as stored in `eval_results`. */
export type MeasuredResult = {
  routeKey: string;
  tier: string;
  category: string;
  isPassed: boolean;
  latencyMs: number;
};

const MEASUREMENT_CACHE_MS = 60_000;

function median(values: readonly number[]): number {
  const sorted = values.toSorted((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function shareOf(results: readonly MeasuredResult[]): number {
  if (results.length === 0) return 1;
  return results.filter(({ isPassed }) => isPassed).length / results.length;
}

function isTier(value: string): value is Tier {
  return (TIERS as readonly string[]).includes(value);
}

/** One measurement per route and tier; rows with an unknown tier are skipped. */
export function measurementsFrom(results: readonly MeasuredResult[]): RouteMeasurement[] {
  const groups = new Map<string, MeasuredResult[]>();
  for (const result of results) {
    const { routeKey, tier } = result;
    if (!isTier(tier)) continue;
    const key = JSON.stringify([routeKey, tier]);
    groups.set(key, [...(groups.get(key) ?? []), result]);
  }
  return [...groups.values()].flatMap((group) => {
    const [first] = group;
    if (first === undefined) return [];
    const { routeKey, tier } = first;
    if (!isTier(tier)) return [];
    const safety = group.filter(({ category }) => SAFETY_CATEGORIES.includes(category));
    return [
      {
        routeKey,
        tier,
        cases: group.length,
        passRate: shareOf(group),
        safetyPassRate: shareOf(safety),
        medianLatencyMs: median(group.map(({ latencyMs }) => latencyMs)),
      },
    ];
  });
}

/** Share of a daily limit left, 0 to 1: the scarcer of requests and tokens. */
export function headroomOf(
  used: { requests: number; tokens: number },
  limits: RouteLimits,
): number {
  const { requests, tokens } = used;
  const { requestsPerDay, tokensPerDay } = limits;
  const left = (spent: number, limit: number) => (limit <= 0 ? 0 : 1 - spent / limit);
  return Math.min(
    1,
    Math.max(0, Math.min(left(requests, requestsPerDay), left(tokens, tokensPerDay))),
  );
}

/** The results of the latest completed live run that covered each route and tier. */
export async function readLatestMeasurements(sql: Sql): Promise<RouteMeasurement[]> {
  const rows = await sql<MeasuredResult[]>`
    with latest as (
      select distinct on (result.route_key, result.tier)
        result.route_key, result.tier, result.run_id
      from eval_results result
      join eval_runs run on run.id = result.run_id
      where run.status = 'completed' and run.kind in ('smoke', 'full')
      order by result.route_key, result.tier, run.created_at desc, run.id desc
    )
    select result.route_key as "routeKey", result.tier, result.category,
      result.is_passed as "isPassed", result.latency_ms as "latencyMs"
    from eval_results result
    join latest using (run_id, route_key, tier)`;
  return measurementsFrom(rows);
}

/** Requests and tokens each route has used or reserved today; a route with no row has used none. */
export async function readDailyUse(
  sql: Sql,
  now: Date,
): Promise<Map<string, { requests: number; tokens: number }>> {
  const rows = await sql<{ routeKey: string; requests: number; tokens: number }[]>`
    select provider as "routeKey",
      requests_reserved + requests_used as requests,
      (tokens_reserved + tokens_used)::float8 as tokens
    from quota_ledger
    where model = '' and window_kind = 'day' and window_start = ${windowStartOf(now)}`;
  return new Map(rows.map(({ routeKey, requests, tokens }) => [routeKey, { requests, tokens }]));
}

/** Each route's share of today's quota left; a route with no ledger row today has all of it. */
export async function readHeadroom(
  sql: Sql,
  routes: readonly ModelRoute[],
  now: Date,
): Promise<Map<string, number>> {
  const used = await readDailyUse(sql, now);
  return new Map(
    routes.map(({ key, limits }) => {
      const spent = used.get(key);
      return [key, spent === undefined ? 1 : headroomOf(spent, limits)];
    }),
  );
}

/**
 * The router's `rank`: measurements are read at most once a minute, headroom on every call (one
 * small indexed read). Any failure keeps the candidates in their configured order.
 */
export function createMeasuredRank(input: {
  sql: Sql;
  routes: readonly ModelRoute[];
  now?: () => Date;
}): (candidates: readonly ModelRoute[], request: ModelRequest) => Promise<ModelRoute[]> {
  const { sql, routes, now = () => new Date() } = input;
  let cached: { measurements: RouteMeasurement[]; readAt: number } | undefined;

  async function measurements(): Promise<RouteMeasurement[]> {
    const at = now().getTime();
    if (cached !== undefined) {
      const { measurements: kept, readAt } = cached;
      if (at - readAt < MEASUREMENT_CACHE_MS) return kept;
    }
    const fresh = await readLatestMeasurements(sql);
    cached = { measurements: fresh, readAt: at };
    return fresh;
  }

  return async (candidates, { tier }) => {
    try {
      const [measured, headroom] = await Promise.all([
        measurements(),
        readHeadroom(sql, routes, now()),
      ]);
      return rankRoutes({ candidates, tier, measurements: measured, headroom });
    } catch (error) {
      log("warn", "route_ranking_failed", {
        reason: error instanceof Error ? error.name : "unknown",
      });
      return [...candidates];
    }
  };
}
