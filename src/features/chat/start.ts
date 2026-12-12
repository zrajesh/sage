/**
 * Starting a chat and the composer drafts kept for it. Used by the shell on every page, so it must
 * not import the chat contracts (they would ship with every route). Public: createConversation,
 * keepChatDraft, peekChatDraft, forgetChatDraft, clearChatDrafts.
 */
import { apiFetch } from "@/features/shell/api-fetch";

/** Starts a chat; with a document id the chat answers from that document only ("Ask about this"). */
export async function createConversation(documentId?: string): Promise<string | undefined> {
  const response = await apiFetch("/api/v1/conversations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(documentId === undefined ? {} : { documentId }),
  }).catch(() => undefined);
  if (response?.ok !== true) {
    return undefined;
  }
  const body: unknown = await response.json().catch(() => undefined);
  const id = typeof body === "object" && body !== null && "id" in body ? body.id : undefined;
  return typeof id === "string" ? id : undefined;
}

const DRAFT_PREFIX = "sage-chat-draft:";

/** Keeps text for a chat's composer (Quick capture's Ask Sage) for this tab only. */
export function keepChatDraft(conversationId: string, text: string): void {
  try {
    window.sessionStorage.setItem(`${DRAFT_PREFIX}${conversationId}`, text);
  } catch {
    // Storage blocked: the chat opens with an empty composer.
  }
}

/** The draft kept for a chat; empty when there is none. It stays until the message is sent. */
export function peekChatDraft(conversationId: string): string {
  try {
    return window.sessionStorage.getItem(`${DRAFT_PREFIX}${conversationId}`) ?? "";
  } catch {
    return "";
  }
}

export function forgetChatDraft(conversationId: string): void {
  try {
    window.sessionStorage.removeItem(`${DRAFT_PREFIX}${conversationId}`);
  } catch {
    // Storage blocked: nothing was kept.
  }
}

/** Forgets every kept chat draft (sign-out). */
export function clearChatDrafts(): void {
  try {
    const keys = Array.from({ length: window.sessionStorage.length }, (_, index) =>
      window.sessionStorage.key(index),
    );
    for (const key of keys) {
      if (key?.startsWith(DRAFT_PREFIX) === true) window.sessionStorage.removeItem(key);
    }
  } catch {
    // Storage blocked: nothing was kept.
  }
}
