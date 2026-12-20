/**
 * Conversations service (CHAT: history, search, rename, archive, delete). Public:
 * createConversation, listConversationPage, getConversation, getChatContext, citedDocumentIds,
 * lastTurns, updateConversation,
 * removeConversation, removeFromMessage, appendMessage, appendBackgroundAnswer, chatRunOf, latestChatRunOf, turnOfRun,
 * lockConversation, and the summary functions from ./summary (ADR-099). Functions take a transaction from withOwner().
 * A conversation may be scoped to one knowledge document; this module stores only its id, and the
 * endpoints ask the knowledge module for its title.
 */
import {
  type ChatBackgroundRun,
  type ChatMessageView,
  type ConversationDetail,
  type ConversationSummary,
} from "@/contracts/chat";
import * as z from "zod/mini";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import {
  cursorTimestamp,
  cursorUuid,
  pageOf,
  type Page,
  type PageRequest,
} from "@/server/platform/http/pagination";
import { approvalStates } from "@/server/modules/approvals/service";
import { latestChatRun, replyUsageOf } from "@/server/modules/usage/service";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import { storedCitations, storedPlan, storedTools } from "./stored";
import * as historyRepository from "./history-repository";
import * as repository from "./repository";

export {
  citedDocumentIds,
  getChatContext,
  lastTurns,
  type ChatContext,
  type LastTurn,
} from "./context";
export {
  chatHistory,
  isSummaryDue,
  pendingSummary,
  storedSummary,
  storeSummary,
  summaryWork,
  type Turn,
} from "./summary";

const DEFAULT_TITLE = "New chat";
/** Pinned chats the sidebar and the chat list show (design 03: up to 5 pinned). */
export const MAX_PINNED_CONVERSATIONS = 5;
const TITLE_FROM_MESSAGE = 60;

/** A conversation id from a URL; anything that is not a UUID is simply not found. */
export function validId(id: string): string {
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  return id;
}

export async function createConversation(
  tx: Tx,
  input: { userId: string; title: string | undefined; documentId?: string | undefined },
): Promise<string> {
  const { userId, title, documentId } = input;
  return await repository.insertConversation(tx, {
    userId,
    title: title ?? "",
    documentId: documentId ?? null,
  });
}

/** A conversation as stored: the detail without the document's title. */
export type ConversationRecord = Omit<ConversationDetail, "document" | "backgroundRun"> & {
  documentId: string | null;
};

function toSummary(row: repository.ConversationRow): ConversationSummary {
  const { id, title, preview, archived_at, pinned_at, updated_at } = row;
  return {
    id,
    title: title === "" ? DEFAULT_TITLE : title,
    preview,
    isArchived: archived_at !== null,
    isPinned: pinned_at !== null,
    updatedAt: updated_at.toISOString(),
  };
}

/**
 * A page of chats, newest first. Active chats without a search show the pinned ones apart:
 * the first page carries them in `pinned` (oldest pin first) and the pages leave them out.
 */
export async function listConversationPage(
  tx: Tx,
  input: { page: PageRequest; isArchived: boolean; search: string | undefined },
): Promise<Page<ConversationSummary> & { pinned: ConversationSummary[] }> {
  const { page, isArchived, search: rawSearch } = input;
  const search = rawSearch === "" ? undefined : rawSearch;
  const isPinnedApart = !isArchived && search === undefined;
  const { limit, position } = page;
  const { updatedAt, id } = position ?? {};
  const cursorAt = cursorTimestamp(updatedAt);
  const cursorId = cursorUuid(id);
  const before =
    cursorAt !== undefined && cursorId !== undefined
      ? { updatedAt: cursorAt, id: cursorId }
      : undefined;
  const rows = await repository.listConversations(tx, {
    isArchived,
    pinned: isPinnedApart ? "exclude" : "any",
    search,
    limit,
    before,
  });
  const pinned =
    isPinnedApart && before === undefined
      ? await repository.listPinnedConversations(tx, MAX_PINNED_CONVERSATIONS)
      : [];
  const { nextCursor, items } = pageOf(rows, limit, ({ updated_at, id: lastId }) => ({
    updatedAt: updated_at.toISOString(),
    id: lastId,
  }));
  return { nextCursor, items: items.map(toSummary), pinned: pinned.map(toSummary) };
}

type View = ChatMessageView;

/** Puts each waiting call's current approval state on its block (approved, rejected, expired). */
async function withApprovalStates(tx: Tx, messages: View[]): Promise<View[]> {
  const ids = messages.flatMap(({ tools }) =>
    tools.flatMap(({ approval }) => (approval === null ? [] : [approval.id])),
  );
  if (ids.length === 0) return messages;
  const states = await approvalStates(tx, { ids, now: new Date() });
  return messages.map((message) => ({
    ...message,
    tools: message.tools.map((block) => {
      const { approval } = block;
      const current = approval === null ? undefined : states.get(approval.id);
      if (approval === null || current === undefined) return { ...block, approval: null };
      const { state, risk, expiresAt } = current;
      return {
        ...block,
        approval: { ...approval, state, risk, expiresAt: expiresAt.toISOString() },
      };
    }),
  }));
}

function toView(row: repository.MessageRow): ChatMessageView {
  const { id, role, content, citations, tool_blocks, plan, usage, created_at } = row;
  const isReply = role === "assistant";
  return {
    id,
    role: isReply ? "assistant" : "user",
    content,
    citations: storedCitations.parse(citations),
    tools: storedTools.parse(tool_blocks),
    plan: isReply ? storedPlan.parse(plan) : null,
    usage: isReply ? replyUsageOf(usage ?? []) : null,
    createdAt: created_at.toISOString(),
  };
}

export async function getConversation(tx: Tx, id: string): Promise<ConversationRecord> {
  const conversation = await repository.findConversation(tx, id);
  if (conversation === undefined) {
    throw errors.notFound();
  }
  const messages = await repository.listMessages(tx, id);
  const { title, archived_at, pinned_at, document_id } = conversation;
  return {
    id,
    title: title === "" ? DEFAULT_TITLE : title,
    isArchived: archived_at !== null,
    isPinned: pinned_at !== null,
    documentId: document_id,
    messages: await withApprovalStates(tx, messages.map(toView)),
  };
}

/**
 * Renames, archives or restores, pins or unpins. Pinning is refused for an archived chat and
 * beyond MAX_PINNED_CONVERSATIONS; pinning a pinned chat changes nothing.
 */
export async function updateConversation(
  tx: Tx,
  input: repository.ConversationChange & { userId: string },
): Promise<void> {
  const { userId, ...change } = input;
  const { id, isPinned, isArchived } = change;
  if (isPinned === true && isArchived !== true) {
    await assertPinnable(tx, { userId, id, isRestoring: isArchived === false });
  }
  if (!(await repository.updateConversation(tx, change))) {
    throw errors.notFound();
  }
}

async function assertPinnable(
  tx: Tx,
  input: { userId: string; id: string; isRestoring: boolean },
): Promise<void> {
  const { userId, id, isRestoring } = input;
  const count = await repository.countPinnedLocked(tx, userId);
  const conversation = await repository.findConversation(tx, id);
  if (conversation === undefined) {
    throw errors.notFound();
  }
  const { pinned_at, archived_at } = conversation;
  if (pinned_at !== null) return;
  if (archived_at !== null && !isRestoring) {
    throw errors.conflict("archived", "Restore this chat before pinning it.");
  }
  if (count >= MAX_PINNED_CONVERSATIONS) {
    throw errors.conflict(
      "pin_limit",
      `You can pin up to ${MAX_PINNED_CONVERSATIONS} chats. Unpin one first.`,
    );
  }
}

export async function removeConversation(tx: Tx, id: string): Promise<void> {
  if (!(await repository.deleteConversation(tx, id))) {
    throw errors.notFound();
  }
}

/** Edit and resend: removes an owner message and all that followed it. */
export async function removeFromMessage(
  tx: Tx,
  input: { conversationId: string; messageId: string },
): Promise<void> {
  if (!(await repository.deleteFromMessage(tx, input))) {
    throw errors.notFound();
  }
  await historyRepository.deleteStaleSummary(tx, input.conversationId);
}

/** Adds a message. The first owner message names an untitled conversation. */
export async function appendMessage(tx: Tx, input: repository.NewMessage): Promise<string> {
  const { conversationId, role, content } = input;
  const conversation = await repository.findConversation(tx, conversationId);
  if (conversation === undefined) {
    throw errors.notFound();
  }
  if (role === "user" && conversation.title === "") {
    const title = content.replace(/\s+/g, " ").slice(0, TITLE_FROM_MESSAGE);
    await repository.updateConversation(tx, {
      id: conversationId,
      title,
      isArchived: undefined,
      now: new Date(),
    });
  }
  return await repository.insertMessage(tx, input);
}

/** Holds the conversation until the transaction ends, so two requests act on it one at a time. */
export async function lockConversation(tx: Tx, id: string): Promise<void> {
  if (!(await repository.lockConversation(tx, id))) {
    throw errors.notFound();
  }
}

/**
 * The newest background run handed off from this chat (ADR-053), shown under the chat only while
 * it answers the latest message: once its answer is saved, or the owner wrote again, it is null.
 */
export async function chatRunOf(
  tx: Tx,
  conversation: {
    id: string;
    messages: readonly Pick<ChatMessageView, "role" | "plan" | "createdAt">[];
  },
): Promise<ChatBackgroundRun | null> {
  const { id: conversationId, messages } = conversation;
  const run = await latestChatRun(tx, conversationId);
  const { role, plan = null, createdAt: lastAt } = messages.at(-1) ?? {};
  // A run answers the last owner message, or carries out the plan of the last reply (ADR-104).
  const isOpenTurn = role === "user" || plan !== null;
  if (run === undefined || !isOpenTurn || lastAt === undefined) {
    return null;
  }
  const { id, status, errorCode, resumeAt, createdAt } = run;
  if (createdAt.getTime() < Date.parse(lastAt)) {
    return null;
  }
  return { id, status, errorCode, resumeAt: resumeAt?.toISOString() ?? null };
}

/**
 * Saves an answer that background work wrote for a chat (a run handed off from the chat) and queues
 * memory extraction for the owner message it answers, as a streamed reply does (outbox, ADR-040).
 * Returns false, saving nothing, when the conversation was deleted meanwhile.
 */
export async function appendBackgroundAnswer(
  tx: Tx,
  input: { userId: string; conversationId: string; content: string; runId: string },
): Promise<boolean> {
  const { userId, conversationId } = input;
  if ((await repository.findConversation(tx, conversationId)) === undefined) {
    return false;
  }
  const ownerMessageId = await repository.findLastOwnerMessageId(tx, conversationId);
  await repository.insertMessage(tx, { ...input, role: "assistant" });
  if (ownerMessageId !== undefined) {
    await enqueueWorkflow(tx, {
      userId,
      kind: "memory_extraction",
      subjectId: ownerMessageId,
      input: { conversationId, messageId: ownerMessageId },
    });
  }
  return true;
}

/**
 * The owner's words in one message, for background work that runs after the turn. Undefined once the
 * message is gone (edited away, conversation deleted).
 */
export async function ownerMessageText(
  tx: Tx,
  ref: { conversationId: string; messageId: string },
): Promise<string | undefined> {
  return await repository.findOwnerMessageText(tx, ref);
}

/** The owner message a streamed reply's run answered, for a follow-up after an approval (CHAT-6). */
export async function turnOfRun(
  tx: Tx,
  input: { conversationId: string; runId: string },
): Promise<{ id: string; content: string } | undefined> {
  return await repository.findTurnOfRun(tx, input);
}

/**
 * `chatRunOf` from the conversation's newest message alone, for checks that run on every send
 * and must not read the whole history (audit B7).
 */
export async function latestChatRunOf(
  tx: Tx,
  conversationId: string,
): Promise<ChatBackgroundRun | null> {
  const last = await repository.findLastMessage(tx, conversationId);
  if (last === undefined) {
    return null;
  }
  const { role, plan, created_at: createdAt } = last;
  const isReply = role === "assistant";
  const message = {
    role: isReply ? ("assistant" as const) : ("user" as const),
    plan: isReply ? storedPlan.parse(plan) : null,
    createdAt: createdAt.toISOString(),
  };
  return await chatRunOf(tx, { id: conversationId, messages: [message] });
}
