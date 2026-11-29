/**
 * Approval endpoints: list what is waiting for the owner and record a decision. The caller has
 * already resolved the owner. Public: listApprovalsResponse, decideApprovalResponse.
 */
import { z } from "zod";
import { decisionBodySchema, type ApprovalItem } from "@/contracts/approvals";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { decideApproval, listPendingApprovals } from "./service";

const RISKS = ["low", "medium", "high"] as const;

function riskOf(value: string): ApprovalItem["risk"] {
  return RISKS.find((risk) => risk === value) ?? "high";
}

export async function listApprovalsResponse(userId: string): Promise<Response> {
  const pending = await withOwner(getDb(), userId, (tx) => listPendingApprovals(tx, new Date()));
  const items = pending.map(({ id, toolId, target, input, risk, expiresAt }) => ({
    id,
    toolId,
    target,
    input: JSON.stringify(input, null, 2),
    risk: riskOf(risk),
    expiresAt: expiresAt.toISOString(),
  }));
  return Response.json({ items });
}

export async function decideApprovalResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  assertSameOrigin(request, getConfig().appUrl);
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  const { success, data } = decisionBodySchema.safeParse(
    await request.json().catch(() => undefined),
  );
  if (!success) {
    throw errors.invalidInput("The request is not valid.");
  }
  const { decision } = data;
  await withOwner(getDb(), userId, (tx) => decideApproval(tx, { id, decision, now: new Date() }));
  return Response.json({ status: decision });
}
