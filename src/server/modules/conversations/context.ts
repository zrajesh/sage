/**
 * What a reply, a handoff or a summary reads about a conversation besides its history window, each
 * with one bounded query (audit B7): the document and the owner's newest message, the documents
 * its messages cited, and its last turns. Public: getChatContext, citedDocumentIds, lastTurns.
 * Functions take a transaction from withOwner().
 */
import type { ChatMessageView } from "@/contracts/chat";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import * as historyRepository from "./history-repository";
import * as repository from "./repository";
import { storedPlan } from "./stored";

export type ChatContext = {
  id: string;
  documentId: string | null;
  /** The owner's newest message: what a new reply answers. */
  lastOwnerMessage: { id: string; content: string } | undefined;
};

/**
 * What a new reply needs from its conversation besides the history (`chatHistory`): its document
 * and the owner's newest message, without reading the other messages (audit B7).
 */
export async function getChatContext(tx: Tx, id: string): Promise<ChatContext> {
  const conversation = await repository.findConversation(tx, id);
  if (conversation === undefined) {
    throw errors.notFound();
  }
  return {
    id,
    documentId: conversation.document_id,
    lastOwnerMessage: await repository.findLastOwnerMessage(tx, id),
  };
}

/** The documents any message of the chat cited (a document chat's own document not included). */
export async function citedDocumentIds(tx: Tx, conversationId: string): Promise<string[]> {
  return await historyRepository.listCitedDocumentIds(tx, conversationId);
}

export type LastTurn = Pick<ChatMessageView, "id" | "role" | "content" | "plan" | "createdAt">;

/**
 * The conversation's newest `count` owner messages and replies, oldest first, with the latest
 * reply's plan: what a handoff checks before it starts. Not found when the conversation is gone.
 */
export async function lastTurns(
  tx: Tx,
  input: { conversationId: string; count: number },
): Promise<{ id: string; messages: LastTurn[] }> {
  const { conversationId, count } = input;
  if ((await repository.findConversation(tx, conversationId)) === undefined) {
    throw errors.notFound();
  }
  const rows = await historyRepository.listLastTurns(tx, { conversationId, limit: count });
  return {
    id: conversationId,
    messages: rows.map(({ id, role, content, plan, created_at }) => {
      const isReply = role === "assistant";
      return {
        id,
        role: isReply ? "assistant" : "user",
        content,
        plan: isReply ? storedPlan.parse(plan) : null,
        createdAt: created_at.toISOString(),
      };
    }),
  };
}
