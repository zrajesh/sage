/**
 * Shared message endpoints. Public: assistResponse (POST /messages/assist: summarize a shared
 * message or draft a reply to copy). Checks the origin and spends a per-owner rate limit.
 */
import { assistBodySchema, MAX_SHARED_MESSAGE_LENGTH } from "@/contracts/messages";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { getChatModel } from "@/server/platform/llm/chat-model";
import { assistWithMessage } from "./assist";
import { readJsonBody } from "@/server/platform/http/limited-form";

/** Model calls allowed per owner in each 10-minute window. */
const ASSIST_LIMIT = 30;
const WINDOW_SECONDS = 600;

export async function assistResponse(input: { request: Request; userId: string }) {
  const { request, userId } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `messages:assist:${userId}`,
    limit: ASSIST_LIMIT,
    windowSeconds: WINDOW_SECONDS,
  });
  const { success, data } = assistBodySchema.safeParse(await readJsonBody(request));
  if (!success) {
    throw errors.invalidInput(
      `Share a message of up to ${MAX_SHARED_MESSAGE_LENGTH.toLocaleString("en")} characters and pick Summarize or Draft a reply.`,
    );
  }
  const { action, text } = data;
  return Response.json(await assistWithMessage({ action, text, model: getChatModel() }));
}
