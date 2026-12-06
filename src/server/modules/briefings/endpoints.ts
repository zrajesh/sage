/**
 * Briefing endpoints (BRF-1 to BRF-4; architecture 02 `/briefings`: latest by kind, generate).
 * Generating needs the same origin and is limited per owner; generating again for the same day or
 * week replaces that briefing, so a repeated request leaves one. Calendar and Gmail are read with
 * the Google integration's token through their own modules.
 * Public: briefingDepsFor, latestBriefingResponse, generateBriefingResponse.
 */
import { z } from "zod";
import { BRIEFING_KIND_VALUES, generateBriefingSchema } from "@/contracts/briefings";
import { listEvents } from "@/server/modules/calendar/service";
import { listNeedsReply } from "@/server/modules/gmail/service";
import { integrationAccess } from "@/server/modules/integrations/service";
import { getConfig } from "@/server/platform/config/config";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { integrationOAuth } from "@/server/platform/oauth/integration-oauth";
import { createProviders } from "@/server/platform/providers";
import { generateBriefing, latestOf, type BriefingDeps } from "./service";

type Owner = { request: Request; userId: string };

/** Each generation reads every source once; a few per hour is plenty for Regenerate. */
const GENERATE_LIMIT = { limit: 20, windowSeconds: 3600 };

/** Briefing dependencies for one owner: Sage's database and the Google readers. */
export function briefingDepsFor(userId: string): BriefingDeps {
  const config = getConfig();
  const db = getDb();
  const now = () => new Date();
  const { gmailApi, calendarApi } = createProviders(config);
  const { accessToken, onRevoked } = integrationAccess({
    ...{ db, userId, oauth: integrationOAuth(config, "google") },
    ...{ keyring: createKeyring({ secret: config.encryptionKey }), now: now() },
  });
  const google = { db, userId, accessToken, onRevoked, now };
  return {
    ...{ db, userId, now },
    readers: {
      events: (range) => listEvents({ ...google, api: calendarApi }, range),
      needsReply: () => listNeedsReply({ ...google, api: gmailApi }),
    },
  };
}

export async function latestBriefingResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  const kind = new URL(request.url).searchParams.get("kind") ?? "daily";
  const { success, data } = z.enum(BRIEFING_KIND_VALUES).safeParse(kind);
  if (!success) {
    throw errors.invalidInput("Kind must be daily or weekly.");
  }
  const briefing = await withOwner(getDb(), userId, (tx) => latestOf(tx, data));
  return Response.json({ briefing });
}

export async function generateBriefingResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), { bucket: `briefings:generate:${userId}`, ...GENERATE_LIMIT });
  const body: unknown = await request.json().catch(() => undefined);
  const { success, data } = generateBriefingSchema.safeParse(body);
  if (!success) {
    throw errors.invalidInput("Kind must be daily or weekly.");
  }
  const briefing = await generateBriefing(briefingDepsFor(userId), data.kind);
  return Response.json({ briefing }, { status: 201 });
}
