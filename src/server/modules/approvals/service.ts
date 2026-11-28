/**
 * Approvals service (TOOL-4, TOOL-5). An approval is valid once, only for the exact action, and
 * only until it expires; anything else executes nothing.
 * Public: requestApproval, listPendingApprovals, decideApproval, consumeApproval, expireApprovals.
 * Every function takes a transaction from withOwner(), so the owner comes from row-level security.
 */
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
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

/** Approve or reject. A missing, foreign, already decided or expired request is a 404. */
export async function decideApproval(
  tx: Tx,
  input: { id: string; decision: "approved" | "rejected"; now: Date },
): Promise<void> {
  const isUpdated = await repository.decide(tx, input);
  if (!isUpdated) {
    throw errors.notFound();
  }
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
