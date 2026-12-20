/**
 * Research report rows (ADR-065). Every query runs in an owner transaction (row-level security).
 * Checkpoint writes are fenced by `checkpoint_seq`: a slice takes the next number when it starts
 * and may write only while the row still holds it, so a worker that lost its lease writes nothing.
 * Cancelling also takes a new fence number, so a slice that is still working stops at its next step.
 * Public: insertReport, beginSlice, saveCheckpoint, endSlice, findReport, listReports, requestCancel,
 * failUnfinished, reopenFailed, holdsFence, isCancelled, latestFinishedPairs.
 */
import type { Tx } from "@/server/platform/db/tx";
import type { ResearchState } from "./state";

export type ReportRow = {
  id: string;
  topic: string;
  depth: string;
  status: string;
  state: unknown;
  estimated_tokens: number;
  resume_at: Date | null;
  failure_code: string | null;
  collection_id: string | null;
  document_id: string | null;
  monitor_weekly: boolean;
  finished_at: Date | null;
  created_at: Date;
};

const COLUMNS = `id, topic, depth, status, state, estimated_tokens, resume_at, failure_code,
  collection_id, document_id, monitor_weekly, finished_at, created_at`;

export async function insertReport(
  tx: Tx,
  report: {
    id: string;
    userId: string;
    topic: string;
    depth: string;
    state: ResearchState;
    estimatedTokens: number;
    collectionId: string | undefined;
    monitorWeekly: boolean;
  },
): Promise<void> {
  const { id, userId, topic, depth, state, estimatedTokens, collectionId, monitorWeekly } = report;
  await tx`
    insert into research_reports
      (id, user_id, topic, depth, state, estimated_tokens, collection_id, monitor_weekly)
    values (${id}, ${userId}, ${topic}, ${depth}, ${tx.json(state)}, ${estimatedTokens},
      ${collectionId ?? null}, ${monitorWeekly})`;
}

/** Starts a slice: the run is running and holds a new fence number; undefined when it has ended. */
export async function beginSlice(
  tx: Tx,
  id: string,
): Promise<{ seq: number; state: unknown; collectionId: string | null } | undefined> {
  const rows = await tx<{ checkpoint_seq: number; state: unknown; collection_id: string | null }[]>`
    update research_reports
    set status = 'running', resume_at = null, checkpoint_seq = checkpoint_seq + 1, updated_at = now()
    where id = ${id} and status in ('queued', 'running', 'awaiting_quota')
    returning checkpoint_seq, state, collection_id`;
  const [row] = rows;
  if (row === undefined) return undefined;
  const { checkpoint_seq: seq, state, collection_id: collectionId } = row;
  return { seq, state, collectionId };
}

/** Saves the state if this slice still holds the fence. False: stop without writing more. */
export async function saveCheckpoint(
  tx: Tx,
  checkpoint: { id: string; seq: number; state: ResearchState },
): Promise<boolean> {
  const { id, seq, state } = checkpoint;
  const rows = await tx`
    update research_reports set state = ${tx.json(state)}, updated_at = now()
    where id = ${id} and checkpoint_seq = ${seq} and status = 'running'
    returning id`;
  return rows.length === 1;
}

export type SliceEnd =
  | { status: "awaiting_quota"; resumeAt: Date }
  | { status: "done"; documentId: string | undefined }
  | { status: "failed"; failureCode: string }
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
  const isFinal = status === "done" || status === "failed" || status === "cancelled";
  const rows = await tx`
    update research_reports
    set status = ${status}, resume_at = ${resumeAt}, failure_code = ${failureCode},
      document_id = coalesce(${documentId}::uuid, document_id),
      finished_at = case when ${isFinal} then now() else finished_at end, updated_at = now()
    where id = ${id} and checkpoint_seq = ${seq} and status = 'running'
    returning id`;
  return rows.length === 1;
}

export async function findReport(tx: Tx, id: string): Promise<ReportRow | undefined> {
  const rows = await tx<ReportRow[]>`
    select ${tx.unsafe(COLUMNS)} from research_reports where id = ${id}`;
  return rows[0];
}

/** One page, newest first, continuing after `before`; reads `limit` + 1 rows to tell if more exist. */
export async function listReports(
  tx: Tx,
  page: { limit: number; before: { at: string; id: string } | undefined },
): Promise<ReportRow[]> {
  const { limit, before } = page;
  const { at = null, id = null } = before ?? {};
  return await tx<ReportRow[]>`
    select ${tx.unsafe(COLUMNS)} from research_reports
    where ${at}::timestamptz is null
      or (date_trunc('milliseconds', created_at), id) < (${at}::timestamptz, ${id}::uuid)
    order by date_trunc('milliseconds', created_at) desc, id desc limit ${limit + 1}`;
}

/**
 * Cancels a run. One that is queued or waiting ends at once; a running one is marked and stops at
 * its next step (its slice sees `isCancelled`). Returns false when the run had already ended.
 */
export async function requestCancel(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`
    update research_reports
    set status = 'cancelled', resume_at = null, finished_at = now(), updated_at = now(),
      checkpoint_seq = checkpoint_seq + 1
    where id = ${id} and status in ('queued', 'running', 'awaiting_quota')
    returning id`;
  return rows.length === 1;
}

/** Ends a run that no attempt will continue (retries used up, or its work was buried). */
export async function failUnfinished(tx: Tx, id: string, failureCode: string): Promise<boolean> {
  const rows = await tx`
    update research_reports
    set status = 'failed', failure_code = ${failureCode}, resume_at = null, finished_at = now(),
      updated_at = now(), checkpoint_seq = checkpoint_seq + 1
    where id = ${id} and status in ('queued', 'running', 'awaiting_quota')
    returning id`;
  return rows.length === 1;
}

/**
 * Queues a run its work gave up on again, for a dead-letter retry: it continues from its last
 * checkpoint, and the fence moves so no older attempt can write. Returns whether it reopened.
 */
export async function reopenFailed(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`
    update research_reports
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
    select 1 from research_reports where id = ${id} and checkpoint_seq = ${seq} and status = 'running'`;
  return rows.length === 1;
}

export async function isCancelled(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`select 1 from research_reports where id = ${id} and status = 'cancelled'`;
  return rows.length === 1;
}

/** The two latest finished reports of each topic (matched without case), newest first. */
export async function latestFinishedPairs(
  tx: Tx,
  topics: readonly string[],
): Promise<{ topic: string; id: string; state: unknown; finished_at: Date }[]> {
  return await tx<{ topic: string; id: string; state: unknown; finished_at: Date }[]>`
    select topic, id, state, finished_at from (
      select topic, id, state, finished_at, row_number() over (
        partition by lower(topic) order by finished_at desc, id desc) as position
      from research_reports
      where status = 'done' and finished_at is not null
        and lower(topic) = any(${topics.map((topic) => topic.toLowerCase())}::text[])
    ) ranked
    where position <= 2
    order by lower(topic), position`;
}
