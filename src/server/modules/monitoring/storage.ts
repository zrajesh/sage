/**
 * Storage meters (design 04 section 19; architecture 08 free plans). Responsibility: the free-plan
 * limits of the database, the files store and workflow events, the database's size on disk, and
 * the estimate of workflow events used this month. Public: STORAGE_LIMITS, EVENTS_PER_WORKFLOW_STEP,
 * databaseBytes, monthStartOf.
 */
import type { Db } from "@/server/platform/db/tx";

const GIGABYTE = 1024 ** 3;

/** Free plans (architecture 08): database 1 GB, files 1 GB, 50,000 workflow events a month. */
export const STORAGE_LIMITS = {
  databaseBytes: GIGABYTE,
  fileBytes: GIGABYTE,
  workflowEventsPerMonth: 50_000,
} as const;

/** A successful workflow step uses 3 events (architecture 07). */
export const EVENTS_PER_WORKFLOW_STEP = 3;

/** Size of the whole database on disk, every owner and system table included. */
export async function databaseBytes(db: Db): Promise<number> {
  const [row] = await db<{ bytes: string }[]>`
    select pg_database_size(current_database())::text as bytes`;
  return Number(row?.bytes ?? 0);
}

/** The first instant of the instant's calendar month in UTC (the event allowance is monthly). */
export function monthStartOf(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}
