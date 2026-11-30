/** Approval API calls from the browser. Public: fetchPendingApprovals, sendDecision, type Decision. */
import { approvalListSchema, type ApprovalItem } from "@/contracts/approvals";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

export type Decision = "approved" | "rejected";

/** Unexpired requests waiting for the owner, oldest first as the server lists them. */
export async function fetchPendingApprovals(): Promise<LoadResult<ApprovalItem[]>> {
  const result = await loadJson("/api/v1/approvals", approvalListSchema);
  if (result.kind !== "loaded") return result;
  const { value } = result;
  return { kind: "loaded", value: value.items };
}

/** Records approve or reject; false when the request is gone, expired or already decided. */
export async function sendDecision(id: string, decision: Decision): Promise<boolean> {
  const response = await apiFetch(`/api/v1/approvals/${id}/decision`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ decision }),
  }).catch(() => undefined);
  return response?.ok === true;
}
