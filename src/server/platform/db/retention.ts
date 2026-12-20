/**
 * Retention of operational rows (architecture 03 section 5, ADR-161). Responsibility: the daily
 * clean-up of rows that only serve the moment they were written, so the free database does not grow
 * without bound: rate-limit windows a day after they closed, idempotency keys once expired, finished
 * background work after 30 days (dead-letter items after 90). Owner rows are cleaned owner by owner under row-level
 * security; rate-limit windows hold no owner. Each part is independent: one failing never stops the
 * others. Public: pruneOperationalData, RETENTION.
 */
import { log } from "@/server/platform/http/logger";
import { listOwnerIds } from "./owners";
import type { Db, Tx } from "./tx";
import { withOwner } from "./with-owner";

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long each kind of row is kept, in days. */
export const RETENTION = {
  rateLimitWindows: 1,
  finishedWork: 30,
  deadWork: 90,
} as const;

export type PruneSummary = {
  rateLimitWindows: number;
  idempotencyKeys: number;
  workflowRecords: number;
};

const daysBefore = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS);

async function pruneOwner(tx: Tx, now: Date): Promise<Omit<PruneSummary, "rateLimitWindows">> {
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
  return { idempotencyKeys: keys.length, workflowRecords: records.length };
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
  };
  const windowsBefore = daysBefore(now, RETENTION.rateLimitWindows);
  try {
    const windows = await db`
      delete from rate_limit_buckets where window_start < ${windowsBefore} returning bucket`;
    summary.rateLimitWindows = windows.length;
  } catch (error: unknown) {
    warn("retention.rate_limits_failed", error);
  }
  for (const userId of await listOwnerIds(db)) {
    try {
      const { idempotencyKeys, workflowRecords } = await withOwner(db, userId, (tx) =>
        pruneOwner(tx, now),
      );
      summary.idempotencyKeys += idempotencyKeys;
      summary.workflowRecords += workflowRecords;
    } catch (error: unknown) {
      warn("retention.owner_failed", error, { userId });
    }
  }
  return summary;
}
