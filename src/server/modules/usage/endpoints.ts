/**
 * Activity endpoints: the owner's runs, newest first (`filter` narrows them: `errors`, `running`
 * for Home, `agent`, `workflows`, `tools`; plus `status`, `source`, `after`, `before`); one run's detail with its approvals; its steps a page
 * at a time; and a cancel request for an unfinished run.
 * Public: listRunsResponse, getRunResponse, listRunStepsResponse, cancelRunResponse.
 */
import { listRunApprovals } from "@/server/modules/approvals/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { parsePage } from "@/server/platform/http/pagination";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { kickDispatcher } from "@/workflows/dispatcher";
import * as z from "zod/mini";
import { cancelRun, getRunHeader } from "./run-detail";
import { RUN_FILTERS, listRuns, type RunFilter, type RunNarrowing } from "./run-list";
import { listRunSteps } from "./service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function runFilter(value: string | null): RunFilter {
  return RUN_FILTERS.find((filter) => filter === value) ?? "all";
}

const narrowingSchema = z.object({
  status: z.optional(z.enum(["completed", "failed", "cancelled", "unfinished"])),
  source: z.optional(z.enum(["chat", "background"])),
  after: z.optional(
    z.pipe(
      z.iso.datetime(),
      z.transform((value) => new Date(value)),
    ),
  ),
  before: z.optional(
    z.pipe(
      z.iso.datetime(),
      z.transform((value) => new Date(value)),
    ),
  ),
});

/** Activity filters from the query string; a malformed one is a 400, never silently ignored. */
function narrowingOf(params: URLSearchParams): RunNarrowing {
  const raw = Object.fromEntries(
    ["status", "source", "after", "before"].flatMap((key) => {
      const value = params.get(key);
      return value === null || value === "" ? [] : [[key, value]];
    }),
  );
  const { success, data } = narrowingSchema.safeParse(raw);
  if (!success) throw errors.invalidInput("The activity filters are not valid.");
  return data;
}

/** A malformed id can never name a run, so it is a 404 like a foreign one. */
function runIdOf(id: string): string {
  if (!UUID.test(id)) throw errors.notFound();
  return id;
}

export async function listRunsResponse(input: {
  request: Request;
  userId: string;
}): Promise<Response> {
  const { request, userId } = input;
  const { searchParams } = new URL(request.url);
  const { limit, position } = parsePage(searchParams);
  const filter = runFilter(searchParams.get("filter"));
  const narrow = narrowingOf(searchParams);
  const page = await withOwner(getDb(), userId, (tx) =>
    listRuns(tx, { limit, position, filter, narrow }),
  );
  return Response.json(page);
}

export async function getRunResponse(input: { userId: string; id: string }): Promise<Response> {
  const { userId, id } = input;
  const runId = runIdOf(id);
  const detail = await withOwner(getDb(), userId, async (tx) => {
    const header = await getRunHeader(tx, runId);
    const approvals = await listRunApprovals(tx, { runId, now: new Date() });
    return { ...header, approvals };
  });
  return Response.json(detail);
}

export async function listRunStepsResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  const runId = runIdOf(id);
  const { limit, position } = parsePage(new URL(request.url).searchParams);
  const page = await withOwner(getDb(), userId, async (tx) => {
    await getRunHeader(tx, runId);
    return await listRunSteps(tx, { runId, limit, position });
  });
  return Response.json(page);
}

export async function cancelRunResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  assertSameOrigin(request, getConfig().appUrl);
  // Same budget as other owner writes (security section 7); a cancel is cheap but still a write.
  await enforceRateLimit(getDb(), {
    bucket: `runs:cancel:${userId}`,
    limit: 120,
    windowSeconds: 600,
  });
  const runId = runIdOf(id);
  await withOwner(getDb(), userId, (tx) => cancelRun(tx, runId, new Date()));
  kickDispatcher();
  return new Response(null, { status: 204 });
}
