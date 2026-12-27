/**
 * Approvals service (TOOL-4, TOOL-5). An approval is valid once, only for the exact action, and
 * only until it expires; anything else executes nothing.
 * Public: requestApproval, listPendingApprovals, listRunApprovals, listApprovalHistory,
 * decideApproval, consumeApproval, expireApprovals, expireRunApprovals, actionApprovalState,
 * approvalStates, findApproval, riskLevel, untrustedSourceLabels (from wording, for other modules).
 * Every function takes a transaction from withOwner(), so the owner comes from row-level security.
 */
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import {
  cursorTimestamp,
  cursorUuid,
  pageOf,
  type CursorPosition,
  type Page,
} from "@/server/platform/http/pagination";
import * as repository from "./repository";

export { untrustedSourceLabels } from "./wording";

export const APPROVAL_TTL_MS = 15 * 60 * 1000;
/** How long an approval stays usable after the owner approves, however close to expiry it was given. */
export const APPROVAL_USE_WINDOW_MS = 15 * 60 * 1000;

export type ApprovalRequestInput = {
  userId: string;
  runId: string;
  toolId: string;
  target: string;
  input: unknown;
  actionHash: Buffer;
  risk: string;
  /** Tools whose untrusted output the run had read before asking (security 4). */
  untrustedSources?: readonly string[];
  /** Of those, the tools whose output screening flagged as a likely injection (ADR-142). */
  flaggedSources?: readonly string[];
};

/** Who asked: the chat whose reply made the call, or a background run (TOOL-4). */
export type Requester =
  { kind: "chat"; conversationId: string; title: string | null } | { kind: "run"; runId: string };

export type ApprovalView = {
  id: string;
  runId: string;
  toolId: string;
  target: string;
  input: unknown;
  risk: string;
  expiresAt: Date;
  requester: Requester;
  /** Tool IDs; the owner sees them through untrustedSourceLabels. */
  untrustedSources: string[];
  /** Of those, the ones screening flagged (ADR-142). */
  flaggedSources: string[];
};

function requesterOf(row: repository.PendingRow): Requester {
  const { run_id: runId, conversation_id: conversationId, conversation_title: title } = row;
  return conversationId === null ? { kind: "run", runId } : { kind: "chat", conversationId, title };
}

export async function requestApproval(
  tx: Tx,
  request: ApprovalRequestInput,
  now: Date,
): Promise<string> {
  const expiresAt = new Date(now.getTime() + APPROVAL_TTL_MS);
  const { untrustedSources = [], flaggedSources = [] } = request;
  const approval = { ...request, untrustedSources, flaggedSources, expiresAt };
  return await repository.insertApproval(tx, approval);
}

export async function listPendingApprovals(tx: Tx, now: Date): Promise<ApprovalView[]> {
  const rows = await repository.listPending(tx, now);
  return rows.map((row) => {
    const { id, run_id: runId, tool_id: toolId, target, input, risk, expires_at: expiresAt } = row;
    const { untrusted_sources: untrustedSources, flagged_sources: flaggedSources } = row;
    const requester = requesterOf(row);
    const sources = { untrustedSources, flaggedSources };
    return { id, runId, toolId, target, input, risk, expiresAt, requester, ...sources };
  });
}

/**
 * Approve or reject. A missing, foreign, already decided or expired request is a 404. Returns the
 * run that asked, so a paused background run can be woken. An approval can then be used until at
 * least APPROVAL_USE_WINDOW_MS after the decision, so a run woken late (queue, quota) still finds it.
 */
/** How many requests the approvals sheet would show now (the top bar's count, design 03). */
export async function countPendingApprovals(tx: Tx, now: Date): Promise<number> {
  return await repository.countPending(tx, now);
}

export async function decideApproval(
  tx: Tx,
  input: { id: string; decision: "approved" | "rejected"; now: Date },
): Promise<string> {
  const useBy = new Date(input.now.getTime() + APPROVAL_USE_WINDOW_MS);
  const runId = await repository.decide(tx, { ...input, useBy });
  if (runId === undefined) {
    throw errors.notFound();
  }
  return runId;
}

/**
 * Where the owner's answer for this exact action in this run stands: `pending` while a request
 * waits, `closed` once it was rejected or ran out of time (the action must not run), `none` when no
 * open request exists (none yet, or the last approval was already used).
 */
export async function actionApprovalState(
  tx: Tx,
  input: { runId: string; actionHash: Buffer; now: Date },
): Promise<"pending" | "closed" | "none"> {
  const { now, ...action } = input;
  const { status, expires_at: expiresAt } = (await repository.latestForAction(tx, action)) ?? {};
  if (status === undefined || expiresAt === undefined || status === "consumed") {
    return "none";
  }
  const isOpen = expiresAt > now;
  if (status === "pending" && isOpen) {
    return "pending";
  }
  return status === "approved" && isOpen ? "none" : "closed";
}

/** True exactly once for a matching approved, unexpired request. */
export async function consumeApproval(
  tx: Tx,
  grant: { runId: string; actionHash: Buffer; now: Date },
): Promise<boolean> {
  return await repository.consume(tx, grant);
}

export async function expireApprovals(tx: Tx, now: Date): Promise<number> {
  return await repository.expireOverdue(tx, now);
}

/**
 * Closes a cancelled run's open requests, so they leave the approvals sheet and can never be
 * approved or used afterwards. Returns how many were closed.
 */
export async function expireRunApprovals(tx: Tx, runId: string, now: Date): Promise<number> {
  return await repository.expireForRun(tx, runId, now);
}

export type RunApprovalView = {
  id: string;
  toolId: string;
  target: string;
  risk: string;
  status: string;
  createdAt: Date;
  decidedAt: Date | null;
};

/** A pending request past its expiry shows as expired even before the sweep marks it. */
function runApprovalView(row: repository.RunApprovalRow, now: Date): RunApprovalView {
  const {
    id,
    tool_id: toolId,
    target,
    risk,
    status,
    expires_at: expiresAt,
    created_at: createdAt,
    decided_at: decidedAt,
  } = row;
  const shown = status === "pending" && expiresAt <= now ? "expired" : status;
  return { id, toolId, target, risk, status: shown, createdAt, decidedAt };
}

/**
 * The approvals one run asked for, for run detail. A pending request past its expiry shows as
 * expired even before the sweep marks it, so the screen never offers a dead approval as waiting.
 */
export async function listRunApprovals(
  tx: Tx,
  input: { runId: string; now: Date },
): Promise<RunApprovalView[]> {
  const { runId, now } = input;
  const rows = await repository.listForRun(tx, runId);
  return rows.map((row) => runApprovalView(row, now));
}

export type ApprovalHistoryView = RunApprovalView & { runId: string };

/** Every approval request, newest first, a page at a time (Activity, Approvals tab). */
export async function listApprovalHistory(
  tx: Tx,
  input: { limit: number; position: CursorPosition | undefined; now: Date },
): Promise<Page<ApprovalHistoryView>> {
  const { limit, position, now } = input;
  const { at: cursorAt, id: cursorId } = position ?? {};
  const at = new Date(cursorTimestamp(cursorAt) ?? "9999-12-31T00:00:00.000Z");
  const lastId = cursorUuid(cursorId) ?? "ffffffff-ffff-ffff-ffff-ffffffffffff";
  const rows = await repository.listHistory(tx, { limit: limit + 1, at, lastId });
  const views = rows.map((row) => {
    const { run_id: runId } = row;
    return { ...runApprovalView(row, now), runId };
  });
  return pageOf(views, limit, ({ createdAt, id }) => ({ at: createdAt.toISOString(), id }));
}

const LEVELS = { read: "low", internal_write: "medium" } as const;

/** How a tool's risk shows on an approval card: reads are low, changes inside Sage medium, else high. */
export function riskLevel(risk: string): "low" | "medium" | "high" {
  if (risk === "low" || risk === "medium") return risk;
  return risk === "read" || risk === "internal_write" ? LEVELS[risk] : "high";
}

export type ApprovalState = {
  state: "pending" | "approved" | "rejected" | "expired";
  risk: "low" | "medium" | "high";
  input: string;
  expiresAt: Date;
};

function stateOf(status: string, isUnexpired: boolean): ApprovalState["state"] {
  if (status === "approved" || status === "consumed") return "approved";
  if (status === "rejected") return "rejected";
  return status === "pending" && isUnexpired ? "pending" : "expired";
}

/**
 * Where each request stands, for the approval cards in a chat (CHAT-6). An approved request that
 * was used counts as approved; a pending one past its expiry as expired, before the sweep marks it.
 * Ids this owner cannot see are left out.
 */
export async function approvalStates(
  tx: Tx,
  input: { ids: readonly string[]; now: Date },
): Promise<Map<string, ApprovalState>> {
  const { ids, now } = input;
  const rows = await repository.listByIds(tx, ids);
  const states = new Map<string, ApprovalState>();
  for (const { id, status, risk, input, expires_at: expiresAt } of rows) {
    const state = stateOf(status, expiresAt > now);
    states.set(id, {
      state,
      risk: riskLevel(risk),
      input: JSON.stringify(input, null, 2),
      expiresAt,
    });
  }
  return states;
}

/** One request with its run, or undefined when this owner has none with that id. */
export async function findApproval(
  tx: Tx,
  id: string,
): Promise<{ runId: string; toolId: string; target: string; input: unknown } | undefined> {
  const [row] = await repository.listByIds(tx, [id]);
  if (row === undefined) return undefined;
  const { run_id: runId, tool_id: toolId, target, input } = row;
  return { runId, toolId, target, input };
}
