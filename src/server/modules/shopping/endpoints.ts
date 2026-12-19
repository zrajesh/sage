/**
 * Shopping endpoints (SHOP-1 to SHOP-8; design 04 section 13a: start, list, get the comparison,
 * cancel). Writes need the same origin and share a per-owner limit; starting takes an
 * Idempotency-Key, so a repeated submit starts one run. The estimate is shown before starting.
 * Watching a product's price makes (or returns) a daily price-watch automation (SHOP-6, ADR-078).
 * Public: one `...Response` function per route.
 */
import * as z from "zod/mini";
import { startShoppingSchema, watchPriceBodySchema } from "@/contracts/shopping";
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
import {
  cancelShopping,
  estimateShopping,
  getShopping,
  listShopping,
  startShopping,
  watchProductPrice,
} from "./service";
import { readJsonBody } from "@/server/platform/http/limited-form";

type Owner = { request: Request; userId: string };
type OneRun = { userId: string; id: string };

/** A run spends search credits and part of a day's quota: starts are limited per owner. */
const START_LIMIT = { limit: 10, windowSeconds: 3600 };

function validId(id: string): string {
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  return id;
}

async function guardWrite(request: Request, userId: string): Promise<void> {
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `shopping:write:${userId}`,
    limit: 120,
    windowSeconds: 600,
  });
}

export function shoppingEstimateResponse(): Response {
  return Response.json(estimateShopping());
}

/** One page of runs, newest first, without reports (`?limit=` up to 100, `?cursor=`). */
export async function listShoppingResponse({ request, userId }: Owner): Promise<Response> {
  const page = parsePage(new URL(request.url).searchParams);
  return Response.json(await withOwner(getDb(), userId, (tx) => listShopping(tx, page)));
}

export async function getShoppingResponse({ userId, id }: OneRun): Promise<Response> {
  const run = await withOwner(getDb(), userId, (tx) => getShopping(tx, validId(id)));
  return Response.json(run);
}

export async function startShoppingResponse({ request, userId }: Owner): Promise<Response> {
  await guardWrite(request, userId);
  const key = requireIdempotencyKey(request);
  const raw: unknown = await readJsonBody(request);
  const input = startShoppingSchema.parse(raw);
  const requestHash = hashRequest(["shopping.start", JSON.stringify(raw ?? null)]);
  const response = await withOwner(getDb(), userId, async (tx) => {
    const start = await beginIdempotent(tx, { userId, key, requestHash });
    if (start.kind === "replay") {
      const { statusCode, response: stored } = start;
      return Response.json(stored, { status: statusCode });
    }
    // Only a new start counts: a replayed submit is free. A refusal rolls the key back.
    await enforceRateLimit(getDb(), { bucket: `shopping:start:${userId}`, ...START_LIMIT });
    const stored = { id: await startShopping(tx, { userId, input }) };
    await completeIdempotent(tx, { userId, key, requestHash, statusCode: 201, response: stored });
    return Response.json(stored, { status: 201 });
  });
  kickDispatcher();
  return response;
}

export async function cancelShoppingResponse(input: Owner & { id: string }): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  await withOwner(getDb(), userId, (tx) => cancelShopping(tx, validId(id)));
  return new Response(null, { status: 204 });
}

export async function watchPriceResponse(input: Owner & { id: string }): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  const raw: unknown = await readJsonBody(request);
  const { productKey } = watchPriceBodySchema.parse(raw);
  const automationId = await withOwner(getDb(), userId, (tx) =>
    watchProductPrice(tx, { userId, id: validId(id), productKey, now: new Date() }),
  );
  return Response.json({ automationId }, { status: 201 });
}
