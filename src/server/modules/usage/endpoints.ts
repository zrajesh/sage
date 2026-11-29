/** Activity endpoint: the owner's runs, newest first. Public: listRunsResponse. */
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { parsePage } from "@/server/platform/http/pagination";
import { listRuns } from "./service";

export async function listRunsResponse(input: {
  request: Request;
  userId: string;
}): Promise<Response> {
  const { request, userId } = input;
  const { searchParams } = new URL(request.url);
  const { limit, position } = parsePage(searchParams);
  const errorsOnly = searchParams.get("filter") === "errors";
  const page = await withOwner(getDb(), userId, (tx) =>
    listRuns(tx, { limit, position, errorsOnly }),
  );
  return Response.json(page);
}
