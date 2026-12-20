/**
 * Approval API calls from the browser. Public: fetchPendingApprovals, approvalItems, sendDecision,
 * type Decision, type DecisionOutcome, APPROVAL_DECIDED_EVENT (sent on window after a recorded decision, so an open chat reloads).
 */
import * as z from "zod/mini";
import { approvalListSchema, type ApprovalItem } from "@/contracts/approvals";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

export type Decision = "approved" | "rejected";

/**
 * What became of a decision: `recorded`; `gone` when the server has no open request (expired,
 * decided elsewhere or removed: a 404); `failed` when the answer never arrived or the server could
 * not record it (network, rate limit, server error), so the request may still be waiting.
 */
export type DecisionOutcome = "recorded" | "gone" | "failed";

export const APPROVAL_DECIDED_EVENT = "sage:approval-decided";

/** The approval list as Home uses it; also validates the page's server-loaded first answer. */
export const approvalItems = z.pipe(
  approvalListSchema,
  z.transform(({ items }: z.output<typeof approvalListSchema>) => items),
);

/** Unexpired requests waiting for the owner, oldest first as the server lists them. */
export async function fetchPendingApprovals(): Promise<LoadResult<ApprovalItem[]>> {
  return await loadJson("/api/v1/approvals", approvalItems);
}

/** Records approve or reject and says what became of it (see DecisionOutcome). */
export async function sendDecision(id: string, decision: Decision): Promise<DecisionOutcome> {
  const response = await apiFetch(`/api/v1/approvals/${id}/decision`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ decision }),
  }).catch(() => undefined);
  if (response === undefined) return "failed";
  const { ok, status } = response;
  if (ok) {
    window.dispatchEvent(new Event(APPROVAL_DECIDED_EVENT));
    return "recorded";
  }
  return status === 404 ? "gone" : "failed";
}
