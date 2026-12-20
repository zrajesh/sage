/**
 * Chat API calls from the browser, with validated responses. Starting a chat and the kept drafts
 * live in ./start, so the shell can use them without loading the chat contracts.
 */
import {
  conversationDetailSchema,
  conversationListSchema,
  type ConversationDetail,
} from "@/contracts/chat";
import type * as z from "zod/mini";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, resultValue, type LoadResult } from "@/features/shell/load-result";
export { createConversation, forgetChatDraft, keepChatDraft, peekChatDraft } from "./start";

const JSON_HEADERS = { "content-type": "application/json" };

/** The first page of the list the screen shows: the active chats, newest first. */
export const FIRST_LIST_PATH = "/api/v1/conversations?limit=50&archived=false&search=";

/** One page of the conversation list; also validates the page's server-loaded first page. */
export type ConversationPage = z.output<typeof conversationListSchema>;
export const conversationPage = conversationListSchema;

/** A page of chats, newest first; `cursor` continues after the previous page. */
export async function fetchConversationPage(input: {
  search: string;
  isArchived: boolean;
  cursor: string | null;
}): Promise<LoadResult<ConversationPage>> {
  const { search, isArchived, cursor } = input;
  const params = new URLSearchParams({ limit: "50", archived: String(isArchived), search });
  if (cursor !== null) params.set("cursor", cursor);
  return await loadJson(`/api/v1/conversations?${params}`, conversationListSchema);
}

/** The conversation, or why it could not be read (a 404 means it does not exist for this owner). */
export async function loadConversation(id: string): Promise<LoadResult<ConversationDetail>> {
  return await loadJson(`/api/v1/conversations/${id}`, conversationDetailSchema);
}

export async function fetchConversation(id: string): Promise<ConversationDetail | undefined> {
  return resultValue(await loadConversation(id));
}

export async function patchConversation(
  id: string,
  change: { title?: string; isArchived?: boolean },
): Promise<boolean> {
  const response = await apiFetch(`/api/v1/conversations/${id}`, {
    method: "PATCH",
    headers: JSON_HEADERS,
    body: JSON.stringify(change),
  }).catch(() => undefined);
  return response?.ok === true;
}

export async function deleteConversation(id: string): Promise<boolean> {
  const response = await apiFetch(`/api/v1/conversations/${id}`, { method: "DELETE" }).catch(
    () => undefined,
  );
  return response?.ok === true;
}

/**
 * Hands the chat's unanswered message to a background run (quota waiting), or, with
 * `planMessageId`, the plan of the latest reply (plan card, ADR-104).
 */
export async function startBackgroundReply(id: string, planMessageId?: string): Promise<boolean> {
  const response = await apiFetch(`/api/v1/conversations/${id}/background`, {
    method: "POST",
    ...(planMessageId === undefined
      ? {}
      : { headers: JSON_HEADERS, body: JSON.stringify({ planMessageId }) }),
  }).catch(() => undefined);
  return response?.ok === true;
}

export type SendBody = { content: string; editMessageId?: string } | { regenerate: true };

export async function postMessage(input: {
  id: string;
  body: SendBody;
  signal: AbortSignal;
}): Promise<Response | undefined> {
  const { id, body, signal } = input;
  const response = await apiFetch(`/api/v1/conversations/${id}/messages`, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
    signal,
  }).catch(() => undefined);
  return response?.ok === true ? response : undefined;
}
