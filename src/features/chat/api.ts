/** Chat API calls from the browser, with validated responses. */
import {
  conversationDetailSchema,
  conversationListSchema,
  type ConversationDetail,
  type ConversationSummary,
} from "@/contracts/chat";
import { apiFetch } from "@/features/shell/api-fetch";

const JSON_HEADERS = { "content-type": "application/json" };

export async function fetchConversations(input: {
  search: string;
  isArchived: boolean;
}): Promise<ConversationSummary[] | undefined> {
  const { search, isArchived } = input;
  const params = new URLSearchParams({ limit: "50", archived: String(isArchived), search });
  const response = await apiFetch(`/api/v1/conversations?${params}`, { cache: "no-store" }).catch(
    () => undefined,
  );
  if (response?.ok !== true) {
    return undefined;
  }
  const { success, data } = conversationListSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? data.items : undefined;
}

export async function fetchConversation(id: string): Promise<ConversationDetail | undefined> {
  const response = await apiFetch(`/api/v1/conversations/${id}`, { cache: "no-store" }).catch(
    () => undefined,
  );
  if (response?.ok !== true) {
    return undefined;
  }
  const { success, data } = conversationDetailSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? data : undefined;
}

/** Starts a chat; with a document id the chat answers from that document only ("Ask about this"). */
export async function createConversation(documentId?: string): Promise<string | undefined> {
  const response = await apiFetch("/api/v1/conversations", {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(documentId === undefined ? {} : { documentId }),
  }).catch(() => undefined);
  if (response?.ok !== true) {
    return undefined;
  }
  const body: unknown = await response.json().catch(() => undefined);
  const id = typeof body === "object" && body !== null && "id" in body ? body.id : undefined;
  return typeof id === "string" ? id : undefined;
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
