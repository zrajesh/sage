/**
 * Workflow endpoints (WF-3, ADR-040): the owner's dead-letter list, and a retry that queues an item
 * again and starts the dispatcher. Public: listDeadLettersResponse, retryDeadLetterResponse.
 */
import * as z from "zod/mini";
import { kickDispatcher, WORKFLOW_RETRY_HANDLERS } from "@/workflows/dispatcher";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { listDeadLetters, retryDeadLetter } from "./service";

export async function listDeadLettersResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  const items = await withOwner(getDb(), userId, (tx) => listDeadLetters(tx));
  return Response.json({ items });
}

export async function retryDeadLetterResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `workflows:retry:${userId}`,
    limit: 60,
    windowSeconds: 600,
  });
  // A malformed id can never name a record, so it is a 404 like a foreign one.
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  await withOwner(getDb(), userId, (tx) =>
    retryDeadLetter(tx, { id, onRetry: WORKFLOW_RETRY_HANDLERS }),
  );
  kickDispatcher();
  return new Response(null, { status: 202 });
}
