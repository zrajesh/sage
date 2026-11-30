/**
 * Activity API calls from the browser, with validated responses.
 * Public: fetchRuns, filterParams, fetchRunningWork, fetchRun, fetchRunSteps, requestCancel,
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

/** Activity filters as the owner sets them; dates are local calendar days (YYYY-MM-DD). */
export type RunFilters = {
  status: "" | "completed" | "failed" | "cancelled" | "unfinished";
  source: "" | "chat" | "background";
  from: string;
  to: string;
};

export const NO_RUN_FILTERS: RunFilters = { status: "", source: "", from: "", to: "" };

/** Start of a local calendar day as an instant; `dayOffset` 1 gives the start of the next day. */
function localDayStart(day: string, dayOffset: number): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (match === null) return null;
  const [, year = "", month = "", date = ""] = match;
  return new Date(Number(year), Number(month) - 1, Number(date) + dayOffset).toISOString();
}

/** Query parameters for the filters; an end day includes that whole day. */
export function filterParams(filters: RunFilters): [string, string][] {
  const { status, source, from, to } = filters;
  const after = localDayStart(from, 0);
  const before = localDayStart(to, 1);
  return [
    ["status", status],
    ["source", source],
    ["after", after ?? ""],
    ["before", before ?? ""],
  ].filter((pair): pair is [string, string] => pair[1] !== "");
}

export async function fetchRuns(input: {
  filter: ActivityFilter;
  filters: RunFilters;
  cursor: string | null;
}): Promise<LoadResult<RunPage>> {
  const { filter, filters, cursor } = input;
  const params = new URLSearchParams([["limit", "25"], ...filterParams(filters)]);
  if (filter !== "all") params.set("filter", filter);
  if (cursor !== null) params.set("cursor", cursor);
  return await loadJson(`/api/v1/activity?${params.toString()}`, runPageSchema);
}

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

/** Queues a dead-letter item again; false when it is gone or could not be reached. */
export async function retryDeadLetter(id: string): Promise<boolean> {
  const path = `/api/v1/workflows/dead-letters/${encodeURIComponent(id)}/retry`;
  const response = await apiFetch(path, { method: "POST" }).catch(() => undefined);
  return response?.ok === true;
}
