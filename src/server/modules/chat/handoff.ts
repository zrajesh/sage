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
 * Public: startChatHandoff, startPlanHandoff, isBackgroundActive, assertNoBackgroundAnswer,
 * readsSensitiveDocument.
 */
import {
  chatHistory,
  chatRunOf,
  getConversation,
  lockConversation,
} from "@/server/modules/conversations/service";
import { anySensitiveDocument } from "@/server/modules/knowledge/service";
import { retrievedContext } from "@/server/modules/memory/service";
import { openProjectNames } from "@/server/modules/projects/service";
import { requestedActs } from "@/server/modules/sandbox/service";
import { startBackgroundRun } from "@/server/modules/usage/service";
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
  conversation: { documentId: string | null; messages: { citations: { documentId: string }[] }[] },
): Promise<boolean> {
  const { documentId, messages } = conversation;
  const cited = messages.flatMap(({ citations }) => citations.map(({ documentId: id }) => id));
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
  const conversation = await getConversation(tx, conversationId);
  if (isBackgroundActive(await chatRunOf(tx, conversation))) {
    throw errors.conflict(
      "background_answer_pending",
      "Sage is answering this chat in the background. Wait for the answer or cancel the run.",
    );
  }
}

type Handoff = { runId: string; isNew: boolean };
type HandoffInput = { userId: string; conversationId: string; embeddings: EmbeddingProvider };
type Conversation = Awaited<ReturnType<typeof getConversation>>;

/** Starts the run for the owner's last message `query`, optionally carrying out a reply's plan. */
async function startHandoffRun(
  tx: Tx,
  input: HandoffInput & { conversation: Conversation; query: string; plan?: Plan },
): Promise<string> {
  const { userId, conversationId, embeddings, conversation, query, plan } = input;
  const { messages: saved } = await chatHistory(tx, conversation);
  // The run answers the owner's last message itself: a reply after it (the plan's) is left out.
  const history = saved.slice(0, saved.findLastIndex(({ role }) => role === "user") + 1);
  const memory = await retrievedContext(tx, { userId, query, embeddings });
  const projects = await openProjectNames(tx);
  const isSensitive = await readsSensitiveDocument(tx, conversation);
  return await startBackgroundRun(tx, {
    userId,
    conversationId,
    messages: modelMessages({ memory, sources: [], history, projects, planToRun: plan }),
    // Only the owner's own last message can ask for an action, one tool at a time (ADR-089).
    requestedTools: requestedActs(query),
    dataClass: isSensitive ? "sensitive" : "personal",
  });
}

/** Starts (or returns) the background run answering the chat's last owner message. */
export async function startChatHandoff(tx: Tx, input: HandoffInput): Promise<Handoff> {
  const { conversationId } = input;
  await lockConversation(tx, conversationId);
  const conversation = await getConversation(tx, conversationId);
  const { role, content: query } = conversation.messages.at(-1) ?? {};
  if (role !== "user" || query === undefined) {
    throw errors.conflict("nothing_to_answer", "The last message already has a reply.");
  }
  const existing = await chatRunOf(tx, conversation);
  if (existing !== null && isBackgroundActive(existing)) {
    return { runId: existing.id, isNew: false };
  }
  return { runId: await startHandoffRun(tx, { ...input, conversation, query }), isNew: true };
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
  const { conversationId, messageId } = input;
  await lockConversation(tx, conversationId);
  const conversation = await getConversation(tx, conversationId);
  const { messages } = conversation;
  const { id, plan = null } = messages.at(-1) ?? {};
  const { role, content: query } = messages.at(-2) ?? {};
  if (id !== messageId || plan === null || role !== "user" || query === undefined) {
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
  return { runId: await startHandoffRun(tx, { ...input, conversation, query, plan }), isNew: true };
}
