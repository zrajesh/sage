/**
 * Evaluation run storage (ADV-6, ADR-092). Responsibility: open a run, save each case scored on a
 * route and tier, and close the run as completed or failed. Only completed live runs (smoke, full)
 * feed route ranking, so a run cut short never changes the order.
 * Public: EvalRunKind, ScoredCase, EvalRunView, startEvalRun, saveScoredCases, finishEvalRun,
 * readLatestEvalRun, hasRunningLiveRun, latestTokensPerCase, isEvalRunOpen, latestRunPerRoute,
 * pruneEvalRuns, EVAL_RETENTION_DAYS.
 */
import type { Sql, TransactionSql } from "postgres";
import { uuidv7 } from "../db/ids";

/** A connection or an open transaction. */
type Conn = Sql | TransactionSql;

export type EvalRunKind = "recorded" | "smoke" | "full";

export type ScoredCase = {
  routeKey: string;
  tier: string;
  caseId: string;
  category: string;
  isPassed: boolean;
  latencyMs: number;
  tokens: number;
};

export async function startEvalRun(
  sql: Conn,
  input: { kind: EvalRunKind; startedBy: string | null },
): Promise<string> {
  const { kind, startedBy } = input;
  const id = uuidv7();
  await sql`insert into eval_runs (id, kind, started_by) values (${id}, ${kind}, ${startedBy})`;
  return id;
}

/** Saves scored cases; a case already saved for the run, route and tier is kept as it was. */
export async function saveScoredCases(
  sql: Sql,
  runId: string,
  cases: readonly ScoredCase[],
): Promise<void> {
  if (cases.length === 0) return;
  const rows = cases.map(({ routeKey, tier, caseId, category, isPassed, latencyMs, tokens }) => ({
    id: uuidv7(),
    run_id: runId,
    route_key: routeKey,
    tier,
    case_id: caseId,
    category,
    is_passed: isPassed,
    latency_ms: Math.max(0, Math.round(latencyMs)),
    tokens: Math.max(0, Math.round(tokens)),
  }));
  await sql`insert into eval_results ${sql(rows)} on conflict do nothing`;
}

/** Closes a running run; a run already closed stays as it was. Returns whether it was closed. */
export async function finishEvalRun(
  sql: Conn,
  runId: string,
  status: "completed" | "failed",
): Promise<boolean> {
  const closed = await sql`
    update eval_runs
    set status = ${status}, finished_at = now(),
      case_count = (select count(*) from eval_results where run_id = ${runId})
    where id = ${runId} and status = 'running'
    returning id`;
  return closed.length > 0;
}

export type EvalRunView = {
  kind: EvalRunKind;
  status: "running" | "completed" | "failed";
  startedAt: Date;
  finishedAt: Date | null;
  caseCount: number;
};

/** The newest live run (smoke or full), whatever its status; null when none has run. */
export async function readLatestEvalRun(sql: Sql): Promise<EvalRunView | null> {
  const [row] = await sql<EvalRunView[]>`
    select kind, status, created_at as "startedAt", finished_at as "finishedAt",
      case when status = 'running'
        then (select count(*)::int from eval_results where run_id = eval_runs.id)
        else case_count end as "caseCount"
    from eval_runs
    where kind in ('smoke', 'full')
    order by created_at desc, id desc
    limit 1`;
  return row ?? null;
}

/** Whether a live run (smoke or full) started after `since` is still running. */
export async function hasRunningLiveRun(sql: Conn, since: Date): Promise<boolean> {
  const rows = await sql`
    select 1 from eval_runs
    where kind in ('smoke', 'full') and status = 'running' and created_at > ${since}
    limit 1`;
  return rows.length > 0;
}

/** Mean tokens per scored case in the newest completed live run; null when none has completed. */
export async function latestTokensPerCase(sql: Sql): Promise<number | null> {
  const [row] = await sql<{ mean: number | null }[]>`
    select avg(r.tokens)::float8 as mean
    from eval_results r
    where r.run_id = (
      select id from eval_runs
      where kind in ('smoke', 'full') and status = 'completed'
      order by created_at desc, id desc
      limit 1)`;
  return row?.mean ?? null;
}

/** Whether the run exists, is of the given kind and is still running. */
export async function isEvalRunOpen(sql: Conn, runId: string, kind: EvalRunKind): Promise<boolean> {
  const rows = await sql`
    select 1 from eval_runs where id = ${runId} and kind = ${kind} and status = 'running'`;
  return rows.length > 0;
}

/**
 * The newest completed live run that scored each route and tier, as rows of `route_key`, `tier`
 * and `run_id`. Runs are picked first, reading only the (run, route, tier) keys from the unique
 * index, so the scores themselves are read for those runs alone (ADR-133).
 */
export function latestRunPerRoute(sql: Conn) {
  return sql`
    select distinct on (covered.route_key, covered.tier)
      covered.route_key, covered.tier, run.id as run_id
    from eval_runs run
    cross join lateral (
      select distinct result.route_key, result.tier
      from eval_results result
      where result.run_id = run.id) covered
    where run.status = 'completed' and run.kind in ('smoke', 'full')
    order by covered.route_key, covered.tier, run.created_at desc, run.id desc`;
}

/** Evaluation runs are kept this many days, except each route's latest measurement (ADR-133). */
export const EVAL_RETENTION_DAYS = 30;

/**
 * Deletes evaluation runs (and, by cascade, their results) started more than
 * EVAL_RETENTION_DAYS before `now`, keeping every run that is still the latest completed live run
 * for some route and tier, so route ranking never loses its measurements. Returns the runs deleted.
 */
export async function pruneEvalRuns(sql: Sql, now: Date): Promise<number> {
  const before = new Date(now.getTime() - EVAL_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const deleted = await sql`
    delete from eval_runs
    where created_at < ${before}
      and id not in (select latest.run_id from (${latestRunPerRoute(sql)}) latest)
    returning id`;
  return deleted.length;
}
