/**
 * Briefing endpoints (BRF-1 to BRF-4; architecture 02 `/briefings`: latest by kind, generate).
 * Generating needs the same origin and is limited per owner; generating again for the same day or
 * week replaces that briefing, so a repeated request leaves one. Calendar and Gmail are read with
 * the Google integration's token through their own modules.
 * Public: latestBriefingResponse, generateBriefingResponse.
 */
import * as z from "zod/mini";
import { BRIEFING_KIND_VALUES, generateBriefingSchema } from "@/contracts/briefings";
import { nextBriefingAt } from "@/server/modules/automations/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { briefingDepsFor, generateBriefing, latestOf } from "./service";
import { readJsonBody } from "@/server/platform/http/limited-form";

type Owner = { request: Request; userId: string };

/** Each generation reads every source once; a few per hour is plenty for Regenerate. */
const GENERATE_LIMIT = { limit: 20, windowSeconds: 3600 };

export async function latestBriefingResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  const kind = new URL(request.url).searchParams.get("kind") ?? "daily";
  const { success, data } = z.enum(BRIEFING_KIND_VALUES).safeParse(kind);
  if (!success) {
    throw errors.invalidInput("Kind must be daily or weekly.");
  }
  const [briefing, next] = await withOwner(getDb(), userId, (tx) =>
    Promise.all([latestOf(tx, data), nextBriefingAt(tx, { kind: data, now: new Date() })]),
  );
  return Response.json({ briefing, nextScheduledAt: next?.toISOString() ?? null });
}

export async function generateBriefingResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), { bucket: `briefings:generate:${userId}`, ...GENERATE_LIMIT });
  const body: unknown = await readJsonBody(request);
  const { success, data } = generateBriefingSchema.safeParse(body);
  if (!success) {
    throw errors.invalidInput("Kind must be daily or weekly.");
  }
  const briefing = await generateBriefing(briefingDepsFor(userId), data.kind);
  return Response.json({ briefing }, { status: 201 });
}
