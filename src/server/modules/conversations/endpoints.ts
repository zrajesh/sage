/**
 * Conversation endpoints. The caller has already resolved the owner. Public:
 * listConversationsResponse, createConversationResponse, getConversationResponse,
 * updateConversationResponse, deleteConversationResponse.
 */
import { z } from "zod";
import {
  createConversationBodySchema,
  updateConversationBodySchema,
  type ConversationDetail,
} from "@/contracts/chat";
import { documentLabel } from "@/server/modules/knowledge/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { parsePage } from "@/server/platform/http/pagination";
import {
  createConversation,
  getConversation,
  listConversationPage,
  removeConversation,
  updateConversation,
} from "./service";

const MAX_SEARCH_LENGTH = 100;

export function validId(id: string): string {
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  return id;
}

async function jsonBody(request: Request): Promise<unknown> {
  return await request.json().catch(() => undefined);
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
  assertSameOrigin(request, getConfig().appUrl);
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
    return { ...record, document: document ?? null } satisfies ConversationDetail;
  });
  return Response.json(detail);
}

export async function updateConversationResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  assertSameOrigin(request, getConfig().appUrl);
  const { success, data } = updateConversationBodySchema.safeParse(await jsonBody(request));
  if (!success) {
    throw errors.invalidInput("The request is not valid.");
  }
  const { title, isArchived } = data;
  await withOwner(getDb(), userId, (tx) =>
    updateConversation(tx, { id: validId(id), title, isArchived, now: new Date() }),
  );
  return Response.json({ status: "updated" });
}

export async function deleteConversationResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await withOwner(getDb(), userId, (tx) => removeConversation(tx, validId(id)));
  return Response.json({ status: "deleted" });
}
