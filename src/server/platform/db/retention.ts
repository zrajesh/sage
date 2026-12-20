/**
 * Retention of operational rows (architecture 03 section 5, ADR-161). Responsibility: the daily
 * clean-up of rows that only serve the moment they were written, so the free database does not grow
 * without bound: rate-limit windows a day after they closed, idempotency keys once expired, finished
 * background work after 30 days (dead-letter items after 90), finished agent runs' stored messages
 * and pending calls after 30 days unless the run can still be retried (ADR-170), per-call usage
 * records folded into daily totals after 90 days, and audit logs after a year. Owner rows are
 * cleaned owner by owner under row-level
 * security; rate-limit windows hold no owner. Each part is independent: one failing never stops the
 * others. Public: pruneOperationalData, RETENTION.
 */
import { log } from "@/server/platform/http/logger";
import { uuidv7 } from "./ids";
import { listOwnerIds } from "./owners";
import type { Db, Tx } from "./tx";
import { withOwner } from "./with-owner";

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long each kind of row is kept, in days. */
export const RETENTION = {
  rateLimitWindows: 1,
  finishedWork: 30,
  deadWork: 90,
  usageDetail: 90,
  runPayloads: 30,
  /** Matches the delete policy on `audit_logs` (migration 0059), which refuses anything newer. */
  auditLogs: 365,
} as const;

export type PruneSummary = {
  rateLimitWindows: number;
  idempotencyKeys: number;
  workflowRecords: number;
  /** Per-call usage records folded into daily totals. */
  usageRecords: number;
  /** Finished runs whose stored messages and pending calls were cleared. */
  runStates: number;
  auditLogs: number;
};

const OWNER_PARTS = [
  "idempotencyKeys",
  "workflowRecords",
  "usageRecords",
  "runStates",
  "auditLogs",
] as const;

const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS);

type DailyTotal = {
  route_key: string;
  tier: string;
  day: Date;
  input_tokens: number;
  output_tokens: number;
  calls: number;
};

/**
 * Folds the owner's per-call usage records of every UTC day that ended `usageDetail` days ago into
 * one daily total per route and tier, in this transaction: the calls are removed and their sums
 * written back at the start of the day, without a run or latency. Totals already written are left.
 */
async function rollUpUsage(tx: Tx, owner: { userId: string; now: Date }): Promise<number> {
  const { userId, now } = owner;
  const { usageDetail } = RETENTION;
  const cutoff = daysBefore(now, usageDetail);
  // Whole UTC days only, so a day is never split between detail and a total.
  const before = new Date(Math.floor(cutoff.getTime() / DAY_MS) * DAY_MS);
  const totals = await tx<DailyTotal[]>`
    with folded as (
      delete from usage_records
      where not is_daily_total and created_at < ${before}
      returning route_key, tier, input_tokens, output_tokens, call_count, created_at
    )
    select route_key, tier, date_trunc('day', created_at, 'UTC') as day,
      sum(input_tokens)::int as input_tokens, sum(output_tokens)::int as output_tokens,
      sum(call_count)::int as calls
    from folded group by route_key, tier, date_trunc('day', created_at, 'UTC')`;
  if (totals.length === 0) {
    return 0;
  }
  const rows = totals.map(({ route_key, tier, day, input_tokens, output_tokens, calls }) => ({
    id: uuidv7(),
    user_id: userId,
    route_key,
    tier,
    input_tokens,
    output_tokens,
    is_daily_total: true,
    call_count: calls,
    created_at: day,
  }));
  await tx`insert into usage_records ${tx(rows)}`;
  return totals.reduce((sum, { calls }) => sum + calls, 0);
}

/**
 * Clears the stored messages and pending calls of the owner's finished runs last changed before
 * `before`, keeping the metadata that run detail and lists read (profile, revisions, counters). A
 * run that can still go on is spared: unfinished, or its workflow record is not finished (a
 * dead-letter item the owner may retry reopens the run from its checkpoint, ADR-160). So is a
 * sub-run whose parent can still go on, because a resumed parent reads its sub-runs' answers.
 * `updated_at` is left, as run duration uses it.
 */
async function trimRunStates(tx: Tx, before: Date): Promise<number> {
  const isSettled = (run: "r" | "p") => tx`
    ${tx(run)}.status in ('completed', 'failed', 'cancelled')
    and ${tx(run)}.updated_at < ${before}
    and not exists (select 1 from workflow_records w
      where w.kind = 'agent_run' and w.subject_id = ${tx(run)}.id
        and w.status not in ('succeeded', 'cancelled'))`;
  const rows = await tx`
    update agent_runs r
    set state = r.state || '{"messages": [], "pending": []}'::jsonb
    where r.state is not null
      and (r.state->'messages' <> '[]'::jsonb or r.state->'pending' <> '[]'::jsonb)
      and ${isSettled("r")}
      and (r.parent_run_id is null or exists (
        select 1 from agent_runs p where p.id = r.parent_run_id and ${isSettled("p")}))
    returning r.id`;
  return rows.length;
}

async function pruneOwner(
  tx: Tx,
  owner: { userId: string; now: Date },
): Promise<Omit<PruneSummary, "rateLimitWindows">> {
  const { now } = owner;
  const keys = await tx`delete from idempotency_keys where expires_at < ${now} returning key`;
  const { finishedWork, deadWork } = RETENTION;
  const finishedBefore = daysBefore(now, finishedWork);
  const deadBefore = daysBefore(now, deadWork);
  // Finished work only: queued and running records are the dispatcher's queue.
  const records = await tx`
    delete from workflow_records
    where (status in ('succeeded', 'cancelled') and finished_at < ${finishedBefore})
       or (status = 'dead' and finished_at < ${deadBefore})
    returning id`;
  const usageRecords = await rollUpUsage(tx, owner);
  const { runPayloads, auditLogs } = RETENTION;
  const runStates = await trimRunStates(tx, daysBefore(now, runPayloads));
  // The delete policy (migration 0059) also refuses any row newer than a year.
  const audits = await tx`
    delete from audit_logs where created_at < ${daysBefore(now, auditLogs)} returning id`;
  return {
    idempotencyKeys: keys.length,
    workflowRecords: records.length,
    usageRecords,
    runStates,
    auditLogs: audits.length,
  };
}

function warn(event: string, error: unknown, fields: Record<string, string> = {}): void {
  log("warn", event, {
    ...fields,
    causeName: error instanceof Error ? error.name : typeof error,
  });
}

/** Runs the daily clean-up for every owner. Returns how many rows each part removed. */
export async function pruneOperationalData(db: Db, now: Date): Promise<PruneSummary> {
  const summary: PruneSummary = {
    rateLimitWindows: 0,
    idempotencyKeys: 0,
    workflowRecords: 0,
    usageRecords: 0,
    runStates: 0,
    auditLogs: 0,
  };
  const { rateLimitWindows } = RETENTION;
  const windowsBefore = daysBefore(now, rateLimitWindows);
  try {
    const windows = await db`
      delete from rate_limit_buckets where window_start < ${windowsBefore} returning bucket`;
    summary.rateLimitWindows = windows.length;
  } catch (error: unknown) {
    warn("retention.rate_limits_failed", error);
  }
  for (const userId of await listOwnerIds(db)) {
    try {
      const counts = await withOwner(db, userId, (tx) => pruneOwner(tx, { userId, now }));
      for (const key of OWNER_PARTS) {
        summary[key] += counts[key];
      }
    } catch (error: unknown) {
      warn("retention.owner_failed", error, { userId });
    }
  }
  return summary;
}
