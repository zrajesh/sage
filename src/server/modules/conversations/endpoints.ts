/**
 * Conversation endpoints. The caller has already resolved the owner. Public:
 * listConversationsResponse, createConversationResponse, getConversationResponse,
 * updateConversationResponse, deleteConversationResponse, chatStartersResponse.
 */
import {
  createConversationBodySchema,
  updateConversationBodySchema,
  type ChatStarters,
  type ConversationDetail,
} from "@/contracts/chat";
import { documentLabel } from "@/server/modules/knowledge/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { parsePage } from "@/server/platform/http/pagination";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import {
  createConversation,
  chatRunOf,
  getConversation,
  listConversationPage,
  removeConversation,
  updateConversation,
  validId,
} from "./service";
import { readJsonBody } from "@/server/platform/http/limited-form";
import { chatStarters } from "./starters";

const MAX_SEARCH_LENGTH = 100;

/** Conversation writes an owner may make in ten minutes (security section 7, ADR-139). */
export const CONVERSATION_WRITE_LIMIT = 600;

async function jsonBody(request: Request): Promise<unknown> {
  return await readJsonBody(request);
}

/** Same-origin check plus a per-owner limit on creating, renaming, archiving and deleting chats. */
async function guardWrite(request: Request, userId: string): Promise<void> {
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `conversations:write:${userId}`,
    limit: CONVERSATION_WRITE_LIMIT,
    windowSeconds: 600,
  });
}

export async function listConversationsResponse(input: {
  request: Request;
  userId: string;
}): Promise<Response> {
  const { request, userId } = input;
  const { searchParams } = new URL(request.url);
  const page = parsePage(searchParams);
  const search = (searchParams.get("search") ?? "").trim().slice(0, MAX_SEARCH_LENGTH);
  const isArchived = searchParams.get("archived") === "true";
  const result = await withOwner(getDb(), userId, (tx) =>
    listConversationPage(tx, { page, isArchived, search }),
  );
  return Response.json(result);
}

export async function createConversationResponse(input: {
  request: Request;
  userId: string;
}): Promise<Response> {
  const { request, userId } = input;
  await guardWrite(request, userId);
  const { success, data } = createConversationBodySchema.safeParse((await jsonBody(request)) ?? {});
  if (!success) {
    throw errors.invalidInput("The request is not valid.");
  }
  const { title, documentId } = data;
  const id = await withOwner(getDb(), userId, async (tx) => {
    // The foreign key alone would accept another owner's document; row-level security here does not.
    if (documentId !== undefined && (await documentLabel(tx, documentId)) === undefined) {
      throw errors.notFound();
    }
    return await createConversation(tx, { userId, title, documentId });
  });
  return Response.json({ id }, { status: 201 });
}

export async function getConversationResponse(input: {
  userId: string;
  id: string;
}): Promise<Response> {
  const { userId, id } = input;
  const detail = await withOwner(getDb(), userId, async (tx) => {
    const { documentId, ...record } = await getConversation(tx, validId(id));
    const document = documentId === null ? undefined : await documentLabel(tx, documentId);
    const backgroundRun = await chatRunOf(tx, record);
    return { ...record, document: document ?? null, backgroundRun } satisfies ConversationDetail;
  });
  return Response.json(detail);
}

/** Suggestions for an empty chat, from the owner's tasks and projects (ADR-177). */
export async function chatStartersResponse(input: { userId: string }): Promise<Response> {
  const { userId } = input;
  const starters = await withOwner(getDb(), userId, chatStarters);
  return Response.json({ starters } satisfies ChatStarters);
}

export async function updateConversationResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  const { success, data } = updateConversationBodySchema.safeParse(await jsonBody(request));
  if (!success) {
    throw errors.invalidInput("The request is not valid.");
  }
  const { title, isArchived, isPinned, projectId } = data;
  await withOwner(getDb(), userId, (tx) =>
    updateConversation(tx, {
      userId,
      id: validId(id),
      title,
      isArchived,
      isPinned,
      projectId,
      now: new Date(),
    }),
  );
  return Response.json({ status: "updated" });
}

export async function deleteConversationResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  await withOwner(getDb(), userId, (tx) => removeConversation(tx, validId(id)));
  return Response.json({ status: "deleted" });
}
