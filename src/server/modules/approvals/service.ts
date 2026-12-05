/**
 * Approvals service (TOOL-4, TOOL-5). An approval is valid once, only for the exact action, and
 * only until it expires; anything else executes nothing.
 * Public: requestApproval, listPendingApprovals, listRunApprovals, listApprovalHistory,
 * decideApproval, consumeApproval, expireApprovals, expireRunApprovals, actionApprovalState.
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

export const APPROVAL_TTL_MS = 15 * 60 * 1000;

export type ApprovalRequestInput = {
  userId: string;
  runId: string;
  toolId: string;
  target: string;
  input: unknown;
  actionHash: Buffer;
  risk: string;
};

export type ApprovalView = {
  id: string;
  runId: string;
  toolId: string;
  target: string;
  input: unknown;
  risk: string;
  expiresAt: Date;
};

export async function requestApproval(
  tx: Tx,
  request: ApprovalRequestInput,
  now: Date,
): Promise<string> {
  const expiresAt = new Date(now.getTime() + APPROVAL_TTL_MS);
  return await repository.insertApproval(tx, { ...request, expiresAt });
}

export async function listPendingApprovals(tx: Tx, now: Date): Promise<ApprovalView[]> {
  const rows = await repository.listPending(tx, now);
  return rows.map(
    ({ id, run_id: runId, tool_id: toolId, target, input, risk, expires_at: expiresAt }) => ({
      id,
      runId,
      toolId,
      target,
      input,
      risk,
      expiresAt,
    }),
  );
}

/**
 * Approve or reject. A missing, foreign, already decided or expired request is a 404. Returns the
 * run that asked, so a paused background run can be woken.
 */
export async function decideApproval(
  tx: Tx,
  input: { id: string; decision: "approved" | "rejected"; now: Date },
): Promise<string> {
  const runId = await repository.decide(tx, input);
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
