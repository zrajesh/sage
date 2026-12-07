/**
 * Evaluation run storage (ADV-6, ADR-092). Responsibility: open a run, save each case scored on a
 * route and tier, and close the run as completed or failed. Only completed live runs (smoke, full)
 * feed route ranking, so a run cut short never changes the order.
 * Public: EvalRunKind, ScoredCase, EvalRunView, startEvalRun, saveScoredCases, finishEvalRun,
 * readLatestEvalRun.
 */
import type { Sql } from "postgres";
import { uuidv7 } from "../db/ids";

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
  sql: Sql,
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
  sql: Sql,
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
