/**
 * Session endpoints for Settings (ACC-3; ADR-096): list, revoke one, sign out the others. Writes need
 * the same origin and share a per-owner limit. The current session is ended with Sign out, not here,
 * so a stray Revoke can never lock the owner out mid-page.
 * Public: listSessionsResponse, revokeSessionResponse, revokeOtherSessionsResponse.
 */
import * as z from "zod/mini";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { revokeOtherSessions, revokeSession, SESSION_IDLE_MS } from "./service";
import { listSessions } from "./sessions";
import { requireSession } from "./web";

async function session(request: Request) {
  return await requireSession({ sql: getDb(), config: getConfig(), request, now: new Date() });
}

async function guardWrite(request: Request) {
  assertSameOrigin(request, getConfig().appUrl);
  const current = await session(request);
  const { userId } = current;
  await enforceRateLimit(getDb(), {
    bucket: `sessions:write:${userId}`,
    limit: 30,
    windowSeconds: 600,
  });
  return current;
}

export async function listSessionsResponse(request: Request): Promise<Response> {
  const { userId, sessionId } = await session(request);
  const items = await listSessions(getDb(), {
    userId,
    currentSessionId: sessionId,
    now: new Date(),
    idleMs: SESSION_IDLE_MS,
  });
  return Response.json({ items });
}

export async function revokeSessionResponse(input: {
  request: Request;
  id: string;
}): Promise<Response> {
  const { request, id } = input;
  const { userId, sessionId } = await guardWrite(request);
  if (!z.uuid().safeParse(id).success) throw errors.notFound();
  if (id === sessionId) {
    throw errors.conflict("current_session", "Use Sign out to end the session on this device.");
  }
  await revokeSession(getDb(), { userId, sessionId: id, now: new Date() });
  return new Response(null, { status: 204 });
}

export async function revokeOtherSessionsResponse(request: Request): Promise<Response> {
  const { userId, sessionId } = await guardWrite(request);
  const revoked = await revokeOtherSessions(getDb(), {
    userId,
    keepSessionId: sessionId,
    now: new Date(),
  });
  return Response.json({ revoked });
}
