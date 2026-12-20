/**
 * The Activity list's run pages from the browser, with the owner's filters. Kept apart from api.ts
 * so screens that only read running work (Home) do not ship the time zone code.
 * Public: fetchRuns, filterParams, FIRST_RUNS_PATH.
 */
import { runPageSchema } from "@/contracts/activity";
import { loadJson, type LoadResult } from "@/features/shell/load-result";
import type { ActivityFilter, RunFilters, RunPage } from "./api";
import { zonedDayStart } from "./zoned-time";

/** Query parameters for the filters; days are in the owner's time zone, an end day included. */
export function filterParams(filters: RunFilters, timeZone: string): [string, string][] {
  const { status, source, from, to } = filters;
  const after = zonedDayStart(from, 0, timeZone);
  const before = zonedDayStart(to, 1, timeZone);
  return [
    ["status", status],
    ["source", source],
    ["after", after ?? ""],
    ["before", before ?? ""],
  ].filter((pair): pair is [string, string] => pair[1] !== "");
}

/** The All tab's first page without filters, as the server also loads it for the first paint. */
export const FIRST_RUNS_PATH = "/api/v1/activity?limit=25";

export async function fetchRuns(input: {
  filter: ActivityFilter;
  filters: RunFilters;
  timeZone: string;
  cursor: string | null;
}): Promise<LoadResult<RunPage>> {
  const { filter, filters, timeZone, cursor } = input;
  const params = new URLSearchParams([["limit", "25"], ...filterParams(filters, timeZone)]);
  if (filter !== "all") params.set("filter", filter);
  if (cursor !== null) params.set("cursor", cursor);
  return await loadJson(`/api/v1/activity?${params.toString()}`, runPageSchema);
}
