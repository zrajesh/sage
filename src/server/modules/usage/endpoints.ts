/**
 * Activity endpoint: the owner's runs, newest first; `filter` is `errors` (failed runs) or
 * `running` (unfinished runs, for Home). Public: listRunsResponse.
 */
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { parsePage } from "@/server/platform/http/pagination";
import { listRuns, type RunFilter } from "./service";

function runFilter(value: string | null): RunFilter {
  return value === "errors" || value === "running" ? value : "all";
}

export async function listRunsResponse(input: {
  request: Request;
  userId: string;
}): Promise<Response> {
  const { request, userId } = input;
  const { searchParams } = new URL(request.url);
  const { limit, position } = parsePage(searchParams);
  const filter = runFilter(searchParams.get("filter"));
  const page = await withOwner(getDb(), userId, (tx) => listRuns(tx, { limit, position, filter }));
  return Response.json(page);
}
