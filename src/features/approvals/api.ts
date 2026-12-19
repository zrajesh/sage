/**
 * Approval API calls from the browser. Public: fetchPendingApprovals, approvalItems, sendDecision,
 * type Decision, APPROVAL_DECIDED_EVENT (sent on window after a recorded decision, so an open chat reloads).
 */
import * as z from "zod/mini";
import { approvalListSchema, type ApprovalItem } from "@/contracts/approvals";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

export type Decision = "approved" | "rejected";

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

/** Records approve or reject; false when the request is gone, expired or already decided. */
export async function sendDecision(id: string, decision: Decision): Promise<boolean> {
  const response = await apiFetch(`/api/v1/approvals/${id}/decision`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ decision }),
  }).catch(() => undefined);
  const isDone = response?.ok === true;
  if (isDone) window.dispatchEvent(new Event(APPROVAL_DECIDED_EVENT));
  return isDone;
}
