/**
 * Profile endpoints for Settings (ACC-4; ADR-095). Writes need the same origin and share a
 * per-owner limit. Public: getOwnerProfileResponse, updateOwnerProfileResponse.
 */
import { updateOwnerProfileBodySchema } from "@/contracts/profile";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { getOwnerProfile, updateOwnerProfile } from "./profile-settings";
import { readJsonBody } from "@/server/platform/http/limited-form";

export async function getOwnerProfileResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  return Response.json(await withOwner(getDb(), userId, getOwnerProfile));
}

export async function updateOwnerProfileResponse(input: {
  request: Request;
  userId: string;
}): Promise<Response> {
  const { request, userId } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `profile:write:${userId}`,
    limit: 120,
    windowSeconds: 600,
  });
  const body = updateOwnerProfileBodySchema.parse(await readJsonBody(request));
  const profile = await withOwner(getDb(), userId, (tx) =>
    updateOwnerProfile(tx, { userId, body }),
  );
  return Response.json(profile);
}
