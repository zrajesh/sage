/**
 * Shopping run rows (ADR-076), fenced like research reports (ADR-065). Every query runs in an owner
 * transaction (row-level security). A slice takes the next `checkpoint_seq` when it starts and may
 * write only while the row still holds it, so a worker that lost its lease writes nothing; cancelling
 * also takes a new number, so a slice that is still working stops at its next step.
 * Public: insertRun, beginSlice, saveCheckpoint, endSlice, findRun, listRuns, requestCancel,
 * failUnfinished, type RunRow, type SliceEnd.
 */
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

export async function listRuns(tx: Tx, limit: number): Promise<RunRow[]> {
  return await tx<RunRow[]>`
    select ${tx.unsafe(COLUMNS)} from shopping_runs order by created_at desc, id desc limit ${limit}`;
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
