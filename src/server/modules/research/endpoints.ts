/**
 * Research endpoints (RSH-1 to RSH-6; architecture 02 `/research`: start, list, get report).
 * Writes need the same origin and share a per-owner limit; starting takes an Idempotency-Key, so a
 * repeated submit starts one run. The estimate is shown before starting (RSH-6).
 * Public: one `...Response` function per route.
 */
import * as z from "zod/mini";
import { RESEARCH_DEPTH_VALUES, startResearchSchema } from "@/contracts/research";
import { createResearchMonitor } from "@/server/modules/automations/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import {
  beginIdempotent,
  completeIdempotent,
  hashRequest,
  requireIdempotencyKey,
} from "@/server/platform/http/idempotency";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { parsePage } from "@/server/platform/http/pagination";
import { kickDispatcher } from "@/workflows/dispatcher";
import { cancelResearch, estimateFor, getResearch, listResearch, startResearch } from "./service";
import { readJsonBody } from "@/server/platform/http/limited-form";

type Owner = { request: Request; userId: string };
type OneReport = { userId: string; id: string };

/** Research spends search credits and much of a day's quota: starts are limited per owner. */
const START_LIMIT = { limit: 10, windowSeconds: 3600 };

function validId(id: string): string {
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  return id;
}

async function guardWrite(request: Request, bucket: string): Promise<void> {
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), { bucket, limit: 120, windowSeconds: 600 });
}

export function estimateResponse(input: { request: Request }): Response {
  const depth = new URL(input.request.url).searchParams.get("depth") ?? "standard";
  const { success, data } = z.enum(RESEARCH_DEPTH_VALUES).safeParse(depth);
  if (!success) {
    throw errors.invalidInput("Depth must be quick, standard or deep.");
  }
  return Response.json(estimateFor(data));
}

/** One page of runs, newest first, without reports (`?limit=` up to 100, `?cursor=`). */
export async function listResearchResponse({ request, userId }: Owner): Promise<Response> {
  const page = parsePage(new URL(request.url).searchParams);
  return Response.json(await withOwner(getDb(), userId, (tx) => listResearch(tx, page)));
}

export async function getResearchResponse({ userId, id }: OneReport): Promise<Response> {
  const report = await withOwner(getDb(), userId, (tx) => getResearch(tx, validId(id)));
  return Response.json(report);
}

export async function startResearchResponse({ request, userId }: Owner): Promise<Response> {
  await guardWrite(request, `research:write:${userId}`);
  const key = requireIdempotencyKey(request);
  const raw: unknown = await readJsonBody(request);
  const input = startResearchSchema.parse(raw);
  const requestHash = hashRequest(["research.start", JSON.stringify(raw ?? null)]);
  const response = await withOwner(getDb(), userId, async (tx) => {
    const start = await beginIdempotent(tx, { userId, key, requestHash });
    if (start.kind === "replay") {
      const { statusCode, response: stored } = start;
      return Response.json(stored, { status: statusCode });
    }
    // Only a new start counts: a replayed submit is free. A refusal rolls the key back.
    await enforceRateLimit(getDb(), { bucket: `research:start:${userId}`, ...START_LIMIT });
    const stored = { id: await startResearch(tx, { userId, input }) };
    if (input.monitorWeekly) {
      // The monitor is made with the run, so a replayed start never makes a second one (ADR-069).
      const { topic, depth, collectionId } = input;
      const action = { type: "research", topic, depth, collectionId } as const;
      await createResearchMonitor(tx, { userId, action, now: new Date() });
    }
    await completeIdempotent(tx, { userId, key, requestHash, statusCode: 201, response: stored });
    return Response.json(stored, { status: 201 });
  });
  kickDispatcher();
  return response;
}

export async function cancelResearchResponse(input: Owner & { id: string }): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, `research:write:${userId}`);
  await withOwner(getDb(), userId, (tx) => cancelResearch(tx, validId(id)));
  return new Response(null, { status: 204 });
}
