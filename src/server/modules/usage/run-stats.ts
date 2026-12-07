/**
 * Run statistics for the monitoring screen (HOME-3). Responsibility: how the owner's runs ended over
 * a period, and how long chat replies took. Sub-runs count with their parent, not on their own.
 * Public: runOutcomes, medianReplyMs, type RunOutcomes. Takes a transaction from withOwner().
 */
import type { Tx } from "@/server/platform/db/tx";

export type RunOutcomes = { completed: number; failed: number; cancelled: number };

/** Runs started since the instant that have finished, by how they ended. */
export async function runOutcomes(tx: Tx, since: Date): Promise<RunOutcomes> {
  const [row] = await tx<RunOutcomes[]>`
    select count(*) filter (where status = 'completed')::int as completed,
      count(*) filter (where status = 'failed')::int as failed,
      count(*) filter (where status = 'cancelled')::int as cancelled
    from agent_runs
    where created_at >= ${since} and parent_run_id is null`;
  return row ?? { completed: 0, failed: 0, cancelled: 0 };
}

/**
 * Median time of the model calls that answered chat since the instant, in milliseconds; null when
 * there were none. Model time is recorded per call (the first streamed token is not recorded).
 */
export async function medianReplyMs(tx: Tx, since: Date): Promise<number | null> {
  const [row] = await tx<{ median: number | null }[]>`
    select percentile_cont(0.5) within group (order by step.latency_ms)::float8 as median
    from agent_steps step
    join agent_runs run on run.id = step.run_id
    where step.kind = 'model' and step.status = 'ok' and step.latency_ms is not null
      and run.driver = 'stream' and run.parent_run_id is null and step.created_at >= ${since}`;
  return row?.median ?? null;
}
