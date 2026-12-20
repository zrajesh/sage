/**
 * Shopping run rows (ADR-076), fenced like research reports (ADR-065). Every query runs in an owner
 * transaction (row-level security). A slice takes the next `checkpoint_seq` when it starts and may
 * write only while the row still holds it, so a worker that lost its lease writes nothing; cancelling
 * also takes a new number, so a slice that is still working stops at its next step.
 * Public: insertRun, beginSlice, saveCheckpoint, endSlice, findRun, listRuns, requestCancel,
 * failUnfinished, reopenFailed, lastPricedCheck, insertPriceCheck, holdsFence, isCancelled, type RunRow,
 * type SliceEnd.
 */
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import type { ShoppingState } from "./state";

export type RunRow = {
  id: string;
  request: string;
  status: string;
  state: unknown;
  estimated_tokens: number;
  resume_at: Date | null;
  failure_code: string | null;
  document_id: string | null;
  finished_at: Date | null;
  created_at: Date;
};

const COLUMNS = `id, request, status, state, estimated_tokens, resume_at, failure_code, document_id,
  finished_at, created_at`;
const UNFINISHED = ["queued", "running", "awaiting_quota"];

export async function insertRun(
  tx: Tx,
  run: {
    id: string;
    userId: string;
    request: string;
    state: ShoppingState;
    estimatedTokens: number;
    collectionId: string | undefined;
  },
): Promise<void> {
  const { id, userId, request, state, estimatedTokens, collectionId } = run;
  await tx`
    insert into shopping_runs (id, user_id, request, state, estimated_tokens, collection_id)
    values (${id}, ${userId}, ${request}, ${tx.json(state)}, ${estimatedTokens},
      ${collectionId ?? null})`;
}

/** Starts a slice: the run is running and holds a new fence number; undefined when it has ended. */
export async function beginSlice(
  tx: Tx,
  id: string,
): Promise<{ seq: number; state: unknown; collectionId: string | null } | undefined> {
  const rows = await tx<{ checkpoint_seq: number; state: unknown; collection_id: string | null }[]>`
    update shopping_runs
    set status = 'running', resume_at = null, checkpoint_seq = checkpoint_seq + 1, updated_at = now()
    where id = ${id} and status in ${tx(UNFINISHED)}
    returning checkpoint_seq, state, collection_id`;
  const [row] = rows;
  if (row === undefined) return undefined;
  const { checkpoint_seq: seq, state, collection_id: collectionId } = row;
  return { seq, state, collectionId };
}

/** Saves the state if this slice still holds the fence. False: stop without writing more. */
export async function saveCheckpoint(
  tx: Tx,
  checkpoint: { id: string; seq: number; state: ShoppingState },
): Promise<boolean> {
  const { id, seq, state } = checkpoint;
  const rows = await tx`
    update shopping_runs set state = ${tx.json(state)}, updated_at = now()
    where id = ${id} and checkpoint_seq = ${seq} and status = 'running'
    returning id`;
  return rows.length === 1;
}

export type SliceEnd =
  | { status: "awaiting_quota"; resumeAt: Date }
  | { status: "done"; documentId: string | undefined }
  | { status: "failed"; failureCode: string }
  | { status: "needs_input" }
  | { status: "cancelled" }
  | { status: "running" };

function columnsOf(outcome: SliceEnd) {
  const none = { resumeAt: null, failureCode: null, documentId: null };
  switch (outcome.status) {
    case "awaiting_quota": {
      const { status, resumeAt } = outcome;
      return { ...none, status, resumeAt };
    }
    case "failed": {
      const { status, failureCode } = outcome;
      return { ...none, status, failureCode };
    }
    case "done": {
      const { status, documentId = null } = outcome;
      return { ...none, status, documentId };
    }
    case "needs_input":
    case "cancelled":
    case "running":
      return { ...none, status: outcome.status };
  }
}

/** Ends a slice under its fence. "running" hands the run to a fresh attempt unchanged. */
export async function endSlice(
  tx: Tx,
  end: { id: string; seq: number; outcome: SliceEnd },
): Promise<boolean> {
  const { id, seq, outcome } = end;
  const { status, resumeAt, failureCode, documentId } = columnsOf(outcome);
  const isFinal = status !== "running" && status !== "awaiting_quota";
  const rows = await tx`
    update shopping_runs
    set status = ${status}, resume_at = ${resumeAt}, failure_code = ${failureCode},
      document_id = coalesce(${documentId}::uuid, document_id),
      finished_at = case when ${isFinal} then now() else finished_at end, updated_at = now()
    where id = ${id} and checkpoint_seq = ${seq} and status = 'running'
    returning id`;
  return rows.length === 1;
}

export async function findRun(tx: Tx, id: string): Promise<RunRow | undefined> {
  const rows = await tx<RunRow[]>`select ${tx.unsafe(COLUMNS)} from shopping_runs where id = ${id}`;
  return rows[0];
}

/** One page, newest first, continuing after `before`; reads `limit` + 1 rows to tell if more exist. */
export async function listRuns(
  tx: Tx,
  page: { limit: number; before: { at: string; id: string } | undefined },
): Promise<RunRow[]> {
  const { limit, before } = page;
  const { at = null, id = null } = before ?? {};
  return await tx<RunRow[]>`
    select ${tx.unsafe(COLUMNS)} from shopping_runs
    where ${at}::timestamptz is null
      or (date_trunc('milliseconds', created_at), id) < (${at}::timestamptz, ${id}::uuid)
    order by date_trunc('milliseconds', created_at) desc, id desc limit ${limit + 1}`;
}

/** Cancels a run that has not ended. Returns false when the run had already ended. */
export async function requestCancel(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`
    update shopping_runs
    set status = 'cancelled', resume_at = null, finished_at = now(), updated_at = now(),
      checkpoint_seq = checkpoint_seq + 1
    where id = ${id} and status in ${tx(UNFINISHED)}
    returning id`;
  return rows.length === 1;
}

/** Ends a run that no attempt will continue (retries used up, or its work was buried). */
export async function failUnfinished(tx: Tx, id: string, failureCode: string): Promise<boolean> {
  const rows = await tx`
    update shopping_runs
    set status = 'failed', failure_code = ${failureCode}, resume_at = null, finished_at = now(),
      updated_at = now(), checkpoint_seq = checkpoint_seq + 1
    where id = ${id} and status in ${tx(UNFINISHED)}
    returning id`;
  return rows.length === 1;
}

/** The latest priced check of a price watch in a currency (ADR-078), as a number. */
export async function lastPricedCheck(
  tx: Tx,
  watch: { automationId: string; currency: string },
): Promise<number | undefined> {
  const { automationId, currency } = watch;
  const rows = await tx<{ amount: string }[]>`
    select amount from price_checks
    where automation_id = ${automationId} and currency = ${currency} and status = 'priced'
    order by checked_at desc, id desc limit 1`;
  const [row] = rows;
  return row === undefined ? undefined : Number(row.amount);
}

/** Records a run's price check once; false when the run was already recorded. */
export async function insertPriceCheck(
  tx: Tx,
  check: {
    userId: string;
    automationId: string;
    runId: string;
    currency: string;
    lowest: { amount: number; url: string } | null;
    pagesRead: number;
    pagesBlocked: number;
    checkedAt: Date;
  },
): Promise<boolean> {
  const { userId, automationId, runId, currency, lowest, pagesRead, pagesBlocked, checkedAt } =
    check;
  const { amount = null, url = null } = lowest ?? {};
  const rows = await tx`
    insert into price_checks (id, user_id, automation_id, run_id, status, amount, currency, url,
      pages_read, pages_blocked, checked_at)
    values (${uuidv7()}, ${userId}, ${automationId}, ${runId},
      ${amount === null ? "no_price" : "priced"}, ${amount === null ? null : amount.toFixed(2)},
      ${currency}, ${url}, ${pagesRead}, ${pagesBlocked}, ${checkedAt})
    on conflict (run_id) do nothing
    returning id`;
  return rows.length === 1;
}

/**
 * Queues a run its work gave up on again, for a dead-letter retry: it continues from its last
 * checkpoint, and the fence moves so no older attempt can write. Returns whether it reopened.
 */
export async function reopenFailed(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`
    update shopping_runs
    set status = 'queued', failure_code = null, finished_at = null, resume_at = null,
      updated_at = now(), checkpoint_seq = checkpoint_seq + 1
    where id = ${id} and status = 'failed' and failure_code = 'retries_exhausted'
    returning id`;
  return rows.length === 1;
}

/** True while the run still runs under this fence: a cancel or a newer attempt moves `seq`. */
export async function holdsFence(tx: Tx, fence: { id: string; seq: number }): Promise<boolean> {
  const { id, seq } = fence;
  const rows = await tx`
    select 1 from shopping_runs where id = ${id} and checkpoint_seq = ${seq} and status = 'running'`;
  return rows.length === 1;
}

export async function isCancelled(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`select 1 from shopping_runs where id = ${id} and status = 'cancelled'`;
  return rows.length === 1;
}
