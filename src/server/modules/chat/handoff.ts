/**
 * Chat handoff to a background run (design 04 section 5, quota waiting: "Run in background when
 * available"; ADR-053). Responsibility: answer the owner's last chat message in a workflow-driven
 * agent run that waits for quota instead of failing; the answer is saved to the chat when the run
 * completes (workflows/agent-run.ts). The run reads the same instructions, memory and history as
 * the chat reply, but no new document passages (their citations could not be checked once the
 * chat has moved on); it routes as sensitive when the chat's document or any document a reply cited
 * is sensitive. The run may propose only the acting tools the owner's last message asks for
 * (ADR-089). One handoff per unanswered message: asking again returns the run already started.
 * The plan card's "Run in background" starts the same kind of run for the latest reply's plan, with
 * the plan given as delimited data (ADR-104).
 * Memory is searched by `prepareHandoff` before the transaction that locks the chat, because the
 * search calls the embedding provider (audit B6); the locked start refuses when the chat changed.
 * Public: prepareHandoff, startChatHandoff, startPlanHandoff, isBackgroundActive,
 * assertNoBackgroundAnswer, readsSensitiveDocument.
 */
import {
  chatHistory,
  chatRunOf,
  citedDocumentIds,
  getChatContext,
  lastTurns,
  latestChatRunOf,
  lockConversation,
} from "@/server/modules/conversations/service";
import { anySensitiveDocument } from "@/server/modules/knowledge/service";
import { retrievedContext } from "@/server/modules/memory/service";
import { decisionsContext, openProjectNames } from "@/server/modules/projects/service";
import { requestedActs } from "@/server/modules/sandbox/service";
import { ownerUrlsOf } from "@/server/modules/tools/service";
import {
  CHAT_HISTORY_SOURCE,
  isChatTainted,
  startBackgroundRun,
} from "@/server/modules/usage/service";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import type { EmbeddingProvider } from "@/server/platform/embeddings/types";
import type { Plan } from "@/contracts/chat";
import { modelMessages } from "./reply";

const ACTIVE = new Set(["queued", "running", "awaiting_quota", "awaiting_approval"]);

/**
 * Whether the chat has read a sensitive document: its own document, or any document a reply cited.
 * Earlier replies may quote it, so every model call that sends the history is sensitive (ADR-051).
 */
export async function readsSensitiveDocument(
  tx: Tx,
  conversation: { id: string; documentId: string | null },
): Promise<boolean> {
  const { id, documentId } = conversation;
  const cited = await citedDocumentIds(tx, id);
  return await anySensitiveDocument(tx, documentId === null ? cited : [documentId, ...cited]);
}

/** Whether a handed-off run is still answering (not completed, failed or cancelled). */
export function isBackgroundActive(run: { status: string } | null): boolean {
  return run !== null && ACTIVE.has(run.status);
}

/**
 * Locks the chat and refuses a new or edited owner message while a background run answers its last
 * one: the answer would land after the wrong question. Called in the transaction that writes the
 * message, so a handoff started from another tab meanwhile is seen (task 4.7 finding 7).
 */
export async function assertNoBackgroundAnswer(tx: Tx, conversationId: string): Promise<void> {
  await lockConversation(tx, conversationId);
  if (isBackgroundActive(await latestChatRunOf(tx, conversationId))) {
    throw errors.conflict(
      "background_answer_pending",
      "Sage is answering this chat in the background. Wait for the answer or cancel the run.",
    );
  }
}

type Handoff = { runId: string; isNew: boolean };
/** The owner message a handoff answers and the memory found for it, read before the lock. */
export type PreparedHandoff = { query: string; memory: string };
type HandoffInput = { userId: string; conversationId: string; prepared: PreparedHandoff };
type Conversation = Awaited<ReturnType<typeof lastTurns>>;
/** A handoff looks at the last owner message and the reply after it (a plan handoff). */
const TURNS_CHECKED = 2;

/** The owner message a chat handoff answers (the last), or a plan handoff (before the reply). */
function handoffQuery(conversation: Conversation, forPlan: boolean): string | undefined {
  const { role, content } = conversation.messages.at(forPlan ? -2 : -1) ?? {};
  return role === "user" ? content : undefined;
}

/**
 * Reads the message the handoff will answer and searches memory for it, without locking the chat.
 * Call it in its own transaction before `startChatHandoff` or `startPlanHandoff`.
 */
export async function prepareHandoff(
  tx: Tx,
  input: {
    userId: string;
    conversationId: string;
    embeddings: EmbeddingProvider;
    forPlan: boolean;
  },
): Promise<PreparedHandoff> {
  const { userId, conversationId, embeddings, forPlan } = input;
  const query = handoffQuery(
    await lastTurns(tx, { conversationId, count: TURNS_CHECKED }),
    forPlan,
  );
  if (query === undefined) {
    // Nothing to answer: the locked start refuses it, so no search is spent.
    return { query: "", memory: "" };
  }
  return { query, memory: await retrievedContext(tx, { userId, query, embeddings }) };
}

/** Refuses when the chat gained or changed a message since `prepareHandoff` read it. */
function assertUnchanged(prepared: PreparedHandoff, query: string): void {
  if (prepared.query !== query) {
    throw errors.conflict("chat_changed", "The chat changed meanwhile. Try again.");
  }
}

/** Starts the run for the owner's last message `query`, optionally carrying out a reply's plan. */
async function startHandoffRun(
  tx: Tx,
  input: HandoffInput & { query: string; plan?: Plan },
): Promise<string> {
  const { userId, conversationId, prepared, query, plan } = input;
  const { messages: saved, ownerTexts } = await chatHistory(tx, conversationId);
  // The run answers the owner's last message itself: a reply after it (the plan's) is left out.
  const history = saved.slice(0, saved.findLastIndex(({ role }) => role === "user") + 1);
  const projects = await openProjectNames(tx);
  const decisions = await decisionsContext(tx);
  const { documentId } = await getChatContext(tx, conversationId);
  const isSensitive = await readsSensitiveDocument(tx, { id: conversationId, documentId });
  // Words from untrusted content in an earlier reply are in the history this run starts from.
  const isTainted = await isChatTainted(tx, conversationId);
  return await startBackgroundRun(tx, {
    userId,
    conversationId,
    messages: modelMessages({
      memory: [decisions, prepared.memory].filter((part) => part !== "").join("\n\n"),
      sources: [],
      history,
      projects,
      planToRun: plan,
    }),
    // Only the owner's own last message can ask for an action, one tool at a time (ADR-089).
    requestedTools: requestedActs(query),
    // Addresses in the owner's own messages; a tainted run opens no other page (ADR-171).
    ownerUrls: ownerUrlsOf(ownerTexts),
    dataClass: isSensitive ? "sensitive" : "personal",
    taintedBy: isTainted ? [CHAT_HISTORY_SOURCE] : [],
  });
}

/** Starts (or returns) the background run answering the chat's last owner message. */
export async function startChatHandoff(tx: Tx, input: HandoffInput): Promise<Handoff> {
  const { conversationId, prepared } = input;
  await lockConversation(tx, conversationId);
  const conversation = await lastTurns(tx, { conversationId, count: TURNS_CHECKED });
  const query = handoffQuery(conversation, false);
  if (query === undefined) {
    throw errors.conflict("nothing_to_answer", "The last message already has a reply.");
  }
  const existing = await chatRunOf(tx, conversation);
  if (existing !== null && isBackgroundActive(existing)) {
    return { runId: existing.id, isNew: false };
  }
  assertUnchanged(prepared, query);
  return { runId: await startHandoffRun(tx, { ...input, query }), isNew: true };
}

/**
 * Starts (or returns) the background run carrying out the plan of the chat's latest reply
 * (`messageId`). Only the latest reply's plan can run: an older one answers a question the chat
 * has moved on from.
 */
export async function startPlanHandoff(
  tx: Tx,
  input: HandoffInput & { messageId: string },
): Promise<Handoff> {
  const { conversationId, messageId, prepared } = input;
  await lockConversation(tx, conversationId);
  const conversation = await lastTurns(tx, { conversationId, count: TURNS_CHECKED });
  const { id, plan = null } = conversation.messages.at(-1) ?? {};
  const query = handoffQuery(conversation, true);
  if (id !== messageId || plan === null || query === undefined) {
    throw errors.conflict(
      "plan_not_latest",
      "Only the latest reply's plan can run in the background.",
    );
  }
  // A run that failed or was cancelled can be tried again; a finished one added a reply after it.
  const existing = await chatRunOf(tx, conversation);
  if (existing !== null && isBackgroundActive(existing)) {
    return { runId: existing.id, isNew: false };
  }
  assertUnchanged(prepared, query);
  return { runId: await startHandoffRun(tx, { ...input, query, plan }), isNew: true };
}
