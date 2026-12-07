/**
 * Run statistics for the monitoring screen (HOME-3). Responsibility: how the owner's runs ended over
 * a period, and how long chat replies took. Sub-runs count with their parent, not on their own.
 * Public: runOutcomes, medianReplyMs, runsPerDay, modelUseByTier, workflowSlicesSince,
 * type RunOutcomes, type DailyRuns, type TierUse. Takes a transaction from withOwner().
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

export type DailyRuns = { day: string; completed: number; failed: number; cancelled: number };

/**
 * Finished runs per local day (YYYY-MM-DD in the time zone) since the instant, by how they ended.
 * Days without finished runs are left out; the caller fills the gaps.
 */
export async function runsPerDay(
  tx: Tx,
  input: { since: Date; timeZone: string },
): Promise<DailyRuns[]> {
  const { since, timeZone } = input;
  return await tx<DailyRuns[]>`
    select (created_at at time zone ${timeZone})::date::text as day,
      count(*) filter (where status = 'completed')::int as completed,
      count(*) filter (where status = 'failed')::int as failed,
      count(*) filter (where status = 'cancelled')::int as cancelled
    from agent_runs
    where created_at >= ${since} and parent_run_id is null
      and status in ('completed', 'failed', 'cancelled')
    group by 1 order by 1`;
}

export type TierUse = {
  tier: string;
  calls: number;
  p50Ms: number | null;
  p90Ms: number | null;
  p99Ms: number | null;
  inputTokens: number;
  outputTokens: number;
};

/**
 * Model calls since the instant per tier: how many, the 50th, 90th and 99th percentile of model time
 * (null when no call recorded a time), and the tokens read and written. Tiers without calls are left out.
 */
export async function modelUseByTier(tx: Tx, since: Date): Promise<TierUse[]> {
  const rows = await tx<
    {
      tier: string;
      calls: number;
      p50: number | null;
      p90: number | null;
      p99: number | null;
      input: string;
      output: string;
    }[]
  >`
    select tier, count(*)::int as calls,
      percentile_cont(0.5) within group (order by latency_ms)::float8 as p50,
      percentile_cont(0.9) within group (order by latency_ms)::float8 as p90,
      percentile_cont(0.99) within group (order by latency_ms)::float8 as p99,
      coalesce(sum(input_tokens), 0)::text as input, coalesce(sum(output_tokens), 0)::text as output
    from usage_records where created_at >= ${since}
    group by tier order by tier`;
  return rows.map(({ tier, calls, p50, p90, p99, input, output }) => ({
    tier,
    calls,
    p50Ms: p50,
    p90Ms: p90,
    p99Ms: p99,
    inputTokens: Number(input),
    outputTokens: Number(output),
  }));
}

/**
 * Workflow steps (slices) taken by background runs started since the instant, sub-runs included:
 * each slice is one durable step, so this drives the estimate of workflow events used.
 */
export async function workflowSlicesSince(tx: Tx, since: Date): Promise<number> {
  const [row] = await tx<{ slices: string }[]>`
    select coalesce(sum(checkpoint_seq), 0)::text as slices
    from agent_runs where driver = 'workflow' and created_at >= ${since}`;
  return Number(row?.slices ?? 0);
}
