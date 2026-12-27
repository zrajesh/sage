/**
 * Approval persistence. Only this file queries approval_requests. All functions take a
 * transaction opened with withOwner(), so row-level security scopes every query to the owner.
 */
import { uuidv7 } from "@/server/platform/db/ids";
import { toJsonValue } from "@/server/platform/db/json";
import type { Tx } from "@/server/platform/db/tx";

export type ApprovalRow = {
  id: string;
  run_id: string;
  tool_id: string;
  target: string;
  input: unknown;
  risk: string;
  status: string;
  expires_at: Date;
  created_at: Date;
  untrusted_sources: string[];
  flagged_sources: string[];
};

export type NewApproval = {
  userId: string;
  runId: string;
  toolId: string;
  target: string;
  input: unknown;
  actionHash: Buffer;
  risk: string;
  untrustedSources: readonly string[];
  flaggedSources: readonly string[];
  expiresAt: Date;
};

const COLUMNS =
  "id, run_id, tool_id, target, input, risk, status, expires_at, created_at, untrusted_sources, flagged_sources";

export async function insertApproval(tx: Tx, approval: NewApproval): Promise<string> {
  const { userId, runId, toolId, target, input, actionHash, risk, expiresAt } = approval;
  const { untrustedSources, flaggedSources } = approval;
  const id = uuidv7();
  await tx`
    insert into approval_requests (id, user_id, run_id, tool_id, target, input, action_hash, risk, untrusted_sources, flagged_sources, expires_at)
    values (${id}, ${userId}, ${runId}, ${toolId}, ${target}, ${tx.json(toJsonValue(input))}, ${actionHash}, ${risk}, ${untrustedSources}::text[], ${flaggedSources}::text[], ${expiresAt})`;
  return id;
}

/** A pending request with the chat its run answers in, when there is one (the requester). */
export type PendingRow = ApprovalRow & {
  conversation_id: string | null;
  conversation_title: string | null;
};

export async function listPending(tx: Tx, now: Date): Promise<PendingRow[]> {
  return await tx<PendingRow[]>`
    select a.id, a.run_id, a.tool_id, a.target, a.input, a.risk, a.status, a.expires_at,
      a.created_at, a.untrusted_sources, a.flagged_sources, r.conversation_id, c.title as conversation_title
    from approval_requests a
    join agent_runs r on r.id = a.run_id
    left join conversations c on c.id = r.conversation_id
    where a.status = 'pending' and a.expires_at > ${now} order by a.created_at`;
}

/** Counts what listPending lists, without reading the rows (the top bar's badge). */
export async function countPending(tx: Tx, now: Date): Promise<number> {
  const [row] = await tx<{ count: number }[]>`
    select count(*)::int as count from approval_requests a
    join agent_runs r on r.id = a.run_id
    where a.status = 'pending' and a.expires_at > ${now}`;
  return row?.count ?? 0;
}

/**
 * Moves a pending, unexpired request to a decision. Returns its run, or undefined when nothing
 * matched. An approval's expiry becomes its use deadline: never earlier than `useBy`, so an approval
 * given just before the request would have expired still reaches the waiting run.
 */
export async function decide(
  tx: Tx,
  input: { id: string; decision: "approved" | "rejected"; now: Date; useBy: Date },
): Promise<string | undefined> {
  const { id, decision, now, useBy } = input;
  const rows = await tx<{ run_id: string }[]>`
    update approval_requests set status = ${decision}, decided_at = ${now}, updated_at = ${now},
      expires_at = case when ${decision} = 'approved' then greatest(expires_at, ${useBy}) else expires_at end
    where id = ${id} and status = 'pending' and expires_at > ${now} returning run_id`;
  return rows[0]?.run_id;
}

/** The newest request for this exact action in this run, if any. */
export async function latestForAction(
  tx: Tx,
  input: { runId: string; actionHash: Buffer },
): Promise<{ status: string; expires_at: Date } | undefined> {
  const { runId, actionHash } = input;
  const rows = await tx<{ status: string; expires_at: Date }[]>`
    select status, expires_at from approval_requests
    where run_id = ${runId} and action_hash = ${actionHash}
    order by created_at desc, id desc limit 1`;
  return rows[0];
}

/**
 * Single conditional update: approved, unexpired, same run, same action hash. Exactly one row
 * changes or none, so an approval can be used once and only for the exact action.
 */
export async function consume(
  tx: Tx,
  input: { runId: string; actionHash: Buffer; now: Date },
): Promise<boolean> {
  const { runId, actionHash, now } = input;
  const rows = await tx`
    update approval_requests set status = 'consumed', consumed_at = ${now}, updated_at = ${now}
    where id = (
      select id from approval_requests
      where run_id = ${runId} and action_hash = ${actionHash} and status = 'approved' and expires_at > ${now}
      order by created_at limit 1 for update skip locked)
    returning id`;
  return rows.length === 1;
}

/** Marks overdue pending or approved requests as expired. Returns how many changed. */
export async function expireOverdue(tx: Tx, now: Date): Promise<number> {
  const rows = await tx`
    update approval_requests set status = 'expired', updated_at = ${now}
    where status in ('pending', 'approved') and expires_at <= ${now} returning id`;
  return rows.length;
}

/** Expires a run's open requests (the run was cancelled). Returns how many changed. */
export async function expireForRun(tx: Tx, runId: string, now: Date): Promise<number> {
  const rows = await tx`
    update approval_requests set status = 'expired', updated_at = ${now}
    where run_id = ${runId} and status in ('pending', 'approved') returning id`;
  return rows.length;
}

export type RunApprovalRow = {
  id: string;
  tool_id: string;
  target: string;
  risk: string;
  status: string;
  expires_at: Date;
  created_at: Date;
  decided_at: Date | null;
};

/** Every approval request of one run, oldest first (at most a run's tool-call limit). */
export async function listForRun(tx: Tx, runId: string): Promise<RunApprovalRow[]> {
  return await tx<RunApprovalRow[]>`
    select id, tool_id, target, risk, status, expires_at, created_at, decided_at
    from approval_requests where run_id = ${runId} order by created_at, id limit 100`;
}

export type HistoryRow = RunApprovalRow & { run_id: string };

/** Every approval request newest first, after the (created_at, id) position. */
export async function listHistory(
  tx: Tx,
  input: { limit: number; at: Date; lastId: string },
): Promise<HistoryRow[]> {
  const { limit, at, lastId } = input;
  return await tx<HistoryRow[]>`
    select id, run_id, tool_id, target, risk, status, expires_at, created_at, decided_at
    from approval_requests
    where (date_trunc('milliseconds', created_at), id) < (${at}, ${lastId}::uuid)
    order by date_trunc('milliseconds', created_at) desc, id desc limit ${limit}`;
}

/** The requests with these ids that this owner can see (at most a chat's tool blocks). */
export async function listByIds(tx: Tx, ids: readonly string[]): Promise<ApprovalRow[]> {
  if (ids.length === 0) return [];
  return await tx<ApprovalRow[]>`
    select ${tx.unsafe(COLUMNS)} from approval_requests where id = any(${ids}::uuid[])`;
}
