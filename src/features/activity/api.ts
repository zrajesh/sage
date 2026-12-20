/**
 * Activity API calls from the browser, with validated responses.
 * Public: fetchRunningWork, fetchRun, fetchRunSteps, requestCancel,
 * fetchApprovalHistory, fetchDeadLetters, retryDeadLetter.
 */
import {
  runDetailSchema,
  runPageSchema,
  runStepPageSchema,
  type RunDetail,
} from "@/contracts/activity";
import { approvalHistoryPageSchema } from "@/contracts/approvals";
import { deadLetterListSchema, type DeadLetterList } from "@/contracts/workflows";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

export type RunPage = ReturnType<typeof runPageSchema.parse>;

/** Tabs of the activity list; each narrows the runs the server returns. */
export type ActivityFilter = "all" | "agent" | "tools" | "workflows" | "approvals" | "errors";

/** Activity filters as the owner sets them; dates are calendar days (YYYY-MM-DD) in their zone. */
export type RunFilters = {
  status: "" | "completed" | "failed" | "cancelled" | "unfinished";
  source: "" | "chat" | "background";
  from: string;
  to: string;
};

export const NO_RUN_FILTERS: RunFilters = { status: "", source: "", from: "", to: "" };

/** Unfinished runs for Home's Running work card, newest first. */
export async function fetchRunningWork(): Promise<LoadResult<RunPage>> {
  return await loadJson("/api/v1/activity?filter=running&limit=5", runPageSchema);
}

export type RunStepPage = ReturnType<typeof runStepPageSchema.parse>;

/** One run's header and approvals; a 404 failure means it is gone or not the owner's. */
export async function fetchRun(id: string): Promise<LoadResult<RunDetail>> {
  return await loadJson(`/api/v1/activity/runs/${encodeURIComponent(id)}`, runDetailSchema);
}

/** One page of a run's steps, in order. */
export async function fetchRunSteps(input: {
  id: string;
  cursor: string | null;
}): Promise<LoadResult<RunStepPage>> {
  const { id, cursor } = input;
  const params = new URLSearchParams({ limit: "50" });
  if (cursor !== null) params.set("cursor", cursor);
  const path = `/api/v1/activity/runs/${encodeURIComponent(id)}/steps?${params.toString()}`;
  return await loadJson(path, runStepPageSchema);
}

/** Asks an unfinished run to stop; false when it already finished or could not be reached. */
export async function requestCancel(id: string): Promise<boolean> {
  const response = await apiFetch(`/api/v1/activity/runs/${encodeURIComponent(id)}/cancel`, {
    method: "POST",
  }).catch(() => undefined);
  return response?.ok === true;
}

export type ApprovalHistoryPage = ReturnType<typeof approvalHistoryPageSchema.parse>;

/** Every approval request, newest first, a page at a time. */
export async function fetchApprovalHistory(
  cursor: string | null,
): Promise<LoadResult<ApprovalHistoryPage>> {
  const params = new URLSearchParams({ limit: "25" });
  if (cursor !== null) params.set("cursor", cursor);
  return await loadJson(
    `/api/v1/approvals/history?${params.toString()}`,
    approvalHistoryPageSchema,
  );
}

/** Background work whose retries ran out (architecture 07 section 4). */
export async function fetchDeadLetters(): Promise<LoadResult<DeadLetterList>> {
  return await loadJson("/api/v1/workflows/dead-letters", deadLetterListSchema);
}

/** How a dead-letter retry went: queued, refused because its run ended another way, or failed. */
export type RetryResult = "queued" | "ended" | "failed";

/** Queues a dead-letter item again. */
export async function retryDeadLetter(id: string): Promise<RetryResult> {
  const path = `/api/v1/workflows/dead-letters/${encodeURIComponent(id)}/retry`;
  const response = await apiFetch(path, { method: "POST" }).catch(() => undefined);
  if (response === undefined) return "failed";
  const { ok, status } = response;
  if (ok) return "queued";
  return status === 409 ? "ended" : "failed";
}
