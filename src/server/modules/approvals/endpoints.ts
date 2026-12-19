/**
 * Approval endpoints: list what is waiting for the owner and record a decision. The caller has
 * already resolved the owner; and the history of every request for Activity.
 * Public: listApprovalsResponse, approvalHistoryResponse, decideApprovalResponse.
 */
import * as z from "zod/mini";
import { decisionBodySchema } from "@/contracts/approvals";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { parsePage } from "@/server/platform/http/pagination";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { replyAfterDecision } from "@/server/modules/chat/service";
import { wakeWorkflow } from "@/server/modules/workflows/service";
import { kickDispatcher } from "@/workflows/dispatcher";
import { decideApproval, listApprovalHistory, listPendingApprovals, riskLevel } from "./service";
import { actionSentence, requesterItem, untrustedSourceLabels } from "./wording";
import { readJsonBody } from "@/server/platform/http/limited-form";

/** Approval decisions an owner may record in ten minutes (security section 7, ADR-139). */
export const APPROVAL_DECISION_LIMIT = 300;

export async function listApprovalsResponse(userId: string): Promise<Response> {
  const pending = await withOwner(getDb(), userId, (tx) => listPendingApprovals(tx, new Date()));
  const items = pending.map((approval) => {
    const { id, toolId, target, input, risk, expiresAt, requester, untrustedSources } = approval;
    const { flaggedSources } = approval;
    return {
      id,
      toolId,
      action: actionSentence(toolId, target),
      requester: requesterItem(requester),
      target,
      input: JSON.stringify(input, null, 2),
      risk: riskLevel(risk),
      expiresAt: expiresAt.toISOString(),
      untrustedSources: untrustedSourceLabels(untrustedSources),
      flaggedSources: untrustedSourceLabels(flaggedSources),
    };
  });
  return Response.json({ items });
}

export async function approvalHistoryResponse(input: {
  request: Request;
  userId: string;
}): Promise<Response> {
  const { request, userId } = input;
  const { limit, position } = parsePage(new URL(request.url).searchParams);
  const page = await withOwner(getDb(), userId, (tx) =>
    listApprovalHistory(tx, { limit, position, now: new Date() }),
  );
  const { items, nextCursor } = page;
  return Response.json({
    items: items.map(({ id, runId, toolId, risk, status, createdAt, decidedAt }) => ({
      id,
      runId,
      toolId,
      risk,
      status,
      createdAt: createdAt.toISOString(),
      decidedAt: decidedAt === null ? null : decidedAt.toISOString(),
    })),
    nextCursor,
  });
}

export async function decideApprovalResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `approvals:decide:${userId}`,
    limit: APPROVAL_DECISION_LIMIT,
    windowSeconds: 600,
  });
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  const { success, data } = decisionBodySchema.safeParse(await readJsonBody(request));
  if (!success) {
    throw errors.invalidInput("The request is not valid.");
  }
  const { decision } = data;
  const isWoken = await withOwner(getDb(), userId, async (tx) => {
    const runId = await decideApproval(tx, { id, decision, now: new Date() });
    // A background run paused for this answer continues now instead of at the expiry time.
    return await wakeWorkflow(tx, { kind: "agent_run", subjectId: runId });
  });
  if (isWoken) {
    kickDispatcher();
  }
  // A chat reply that waited for this answer gets its follow-up before the owner reloads the chat.
  await replyAfterDecision(getDb(), { userId, approvalId: id, decision });
  return Response.json({ status: decision });
}
