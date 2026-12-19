/**
 * Suggestion endpoints (PRO-1 to PRO-4; architecture 02 `/suggestions` and `/profile`): ranked
 * open or muted suggestions, the owner's decision on one, and the autonomy level. Writes need the
 * same origin and share a per-owner limit. Public: listSuggestionsResponse, decideSuggestionResponse,
 * getProfileResponse, updateProfileResponse.
 */
import {
  autonomySchema,
  suggestionDecisionBodySchema,
  suggestionListQuerySchema,
} from "@/contracts/suggestions";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import {
  decideSuggestion,
  getAutonomy,
  listSuggestions,
  setAutonomy,
  validSuggestionId,
} from "./service";
import { readJsonBody } from "@/server/platform/http/limited-form";

type Owner = { request: Request; userId: string };

async function jsonBody(request: Request): Promise<unknown> {
  return await readJsonBody(request);
}

async function guardWrite(request: Request, userId: string): Promise<void> {
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `suggestions:write:${userId}`,
    limit: 120,
    windowSeconds: 600,
  });
}

export async function listSuggestionsResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  const { searchParams } = new URL(request.url);
  const { status } = suggestionListQuerySchema.parse(Object.fromEntries(searchParams));
  const items = await withOwner(getDb(), userId, (tx) => listSuggestions(tx, { status }));
  return Response.json({ items });
}

/** Accept, dismiss, mute or unmute one suggestion. */
export async function decideSuggestionResponse(input: Owner & { id: string }): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  const { action } = suggestionDecisionBodySchema.parse(await jsonBody(request));
  const result = await withOwner(getDb(), userId, (tx) =>
    decideSuggestion(tx, { userId, id: validSuggestionId(id), action, at: new Date() }),
  );
  return Response.json(result);
}

export async function getProfileResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  const autonomy = await withOwner(getDb(), userId, getAutonomy);
  return Response.json({ autonomy });
}

export async function updateProfileResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  await guardWrite(request, userId);
  const { autonomy: level } = autonomySchema.parse(await jsonBody(request));
  const autonomy = await withOwner(getDb(), userId, (tx) => setAutonomy(tx, { userId, level }));
  return Response.json({ autonomy });
}
