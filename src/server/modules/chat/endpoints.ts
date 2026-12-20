/**
 * Chat endpoints. Send-message streams the reply as server-sent events; background hands the last
 * owner message, or the latest plan, to a background run (ADR-053, ADR-104). Public: sendMessageResponse, backgroundReplyResponse.
 */
import { backgroundBodySchema, sendMessageBodySchema } from "@/contracts/chat";
import {
  appendMessage,
  chatHistory,
  getChatContext,
  isSummaryDue,
  removeFromMessage,
} from "@/server/modules/conversations/service";
import { validId } from "@/server/modules/conversations/service";
import { isChatTainted, recordRunSummary } from "@/server/modules/usage/service";
import { retrievedContext } from "@/server/modules/memory/service";
import { profileContext } from "@/server/modules/access/service";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import { kickDispatcher } from "@/workflows/dispatcher";
import { knowledgeSources, type KnowledgeSource } from "@/server/modules/knowledge/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import type { Db, Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { log } from "@/server/platform/http/logger";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { decisionsContext, openProjectNames } from "@/server/modules/projects/service";
import { uuidv7 } from "@/server/platform/db/ids";
import {
  assertNoBackgroundAnswer,
  readsSensitiveDocument,
  prepareHandoff,
  startChatHandoff,
  startPlanHandoff,
} from "./handoff";
import { replyEvents, toEventStream, type ReplyPorts } from "./reply";
import { createReplyGuard } from "./reply-guard";
import { chatTools } from "./tools";
import { createProviders } from "@/server/platform/providers";
import { getChatModel } from "@/server/platform/llm/chat-model";
import { MAX_JSON_BYTES, readJsonBody, readLimitedText } from "@/server/platform/http/limited-form";

/** One reply at a time per conversation (ADR-016), released when the stream ends. */
const activeReplies = createReplyGuard();
const PAUSE_MS = 15;

/**
 * Saves the reply and queues memory extraction for the owner's message in one transaction (outbox,
 * ADR-040), and a new summary of older messages once one is due (ADR-099). Both run after the
 * commit and never delay the reply.
 */
async function saveReplyAndQueueExtraction(
  db: Db,
  reply: Omit<Parameters<typeof appendMessage>[1], "role"> & { ownerMessageId: string | undefined },
): Promise<string> {
  const { ownerMessageId, userId, conversationId, ...message } = reply;
  const id = await withOwner(db, userId, async (tx) => {
    const replyId = await appendMessage(tx, {
      ...{ userId, conversationId, role: "assistant", ...message },
    });
    if (ownerMessageId !== undefined) {
      const input = { conversationId, messageId: ownerMessageId };
      await enqueueWorkflow(tx, {
        ...{ userId, kind: "memory_extraction", subjectId: ownerMessageId, input },
      });
    }
    if (await isSummaryDue(tx, conversationId)) {
      await enqueueWorkflow(tx, {
        ...{ userId, kind: "conversation_summary", subjectId: replyId, input: { conversationId } },
      });
    }
    return replyId;
  });
  kickDispatcher();
  return id;
}

/** Knowledge passages for a message, searched in their own transaction. */
function sourceFinder(input: {
  db: Db;
  userId: string;
  embeddings: Parameters<typeof knowledgeSources>[1]["embeddings"];
}) {
  const { db, userId, embeddings } = input;
  return async (message: string, documentId: string | null): Promise<KnowledgeSource[]> =>
    // Its own transaction, so a failed search cannot abort the one that stored the message.
    await withOwner(db, userId, (tx) =>
      knowledgeSources(tx, { message, embeddings, documentId }),
    ).catch((error: unknown) => {
      log("error", "chat.knowledge_failed", {
        causeName: error instanceof Error ? error.name : typeof error,
      });
      return [];
    });
}

/** What the owner set themselves for the prompt: profile and project decisions (AGT-2). */
async function ownerContext(tx: Tx): Promise<{ owned: string; projects: string[] }> {
  const parts = [await profileContext(tx), await decisionsContext(tx)];
  const owned = parts.filter((part) => part !== "").join("\n\n");
  return { owned, projects: await openProjectNames(tx) };
}

function portsFor(input: { userId: string; conversationId: string }): {
  ports: ReplyPorts;
  stop: () => void;
} {
  const { userId, conversationId } = input;
  const db = getDb();
  const { embeddings } = createProviders(getConfig());
  let isStopped = false;
  let ownerText = "";
  let ownerMessageId: string | undefined;
  const runId = uuidv7();
  const findSources = sourceFinder({ db, userId, embeddings });
  const ports: ReplyPorts = {
    model: getChatModel(),
    prepare: async (content, editMessageId) => {
      const prepared = await withOwner(db, userId, async (tx) => {
        await assertNoBackgroundAnswer(tx, conversationId);
        if (editMessageId !== undefined) {
          await removeFromMessage(tx, { conversationId, messageId: editMessageId });
        }
        const id =
          content === undefined
            ? undefined
            : await appendMessage(tx, { userId, conversationId, role: "user", content });
        const { documentId, lastOwnerMessage } = await getChatContext(tx, conversationId);
        const isSensitive = await readsSensitiveDocument(tx, { id: conversationId, documentId });
        const { messages: history } = await chatHistory(tx, conversationId);
        ({ content: ownerText = "", id: ownerMessageId } = lastOwnerMessage ?? {});
        const { owned, projects } = await ownerContext(tx);
        const isHistoryTainted = await isChatTainted(tx, conversationId);
        return { id, history, owned, documentId, projects, isSensitive, isHistoryTainted };
      });
      // Memory search calls the embedding provider, so it runs after the transaction that locks
      // the conversation has committed, never while holding that lock (audit B6).
      const memories = await withOwner(db, userId, (tx) =>
        retrievedContext(tx, { userId, query: ownerText, embeddings }),
      );
      const { documentId, owned, ...rest } = prepared;
      const memory = [owned, memories].filter((part) => part !== "").join("\n\n");
      const sources = await findSources(ownerText, documentId);
      return { ...rest, memory, sources, isDocumentChat: documentId !== null };
    },
    tools: () =>
      chatTools({
        db,
        userId,
        runId,
        conversationId,
        messageId: ownerMessageId ?? runId,
        ownerText,
      }),
    saveReply: async ({ text: content, citations, tools, plan }) => {
      const reply = { userId, conversationId, content, citations, tools, plan, runId };
      return await saveReplyAndQueueExtraction(db, { ...reply, ownerMessageId });
    },
    recordRun: async (summary) => {
      // A failure to record must never break the reply the owner is reading.
      await withOwner(db, userId, (tx) =>
        recordRunSummary(tx, { runId, userId, conversationId, ...summary }),
      ).catch((error: unknown) => {
        log("error", "chat.record_run_failed", {
          causeName: error instanceof Error ? error.name : typeof error,
        });
      });
    },
    isStopped: () => isStopped,
    pause: async () => {
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    },
  };
  return {
    ports,
    stop: () => {
      isStopped = true;
    },
  };
}

export async function sendMessageResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  assertSameOrigin(request, getConfig().appUrl);
  const conversationId = validId(id);
  await enforceRateLimit(getDb(), { bucket: `chat:${userId}`, limit: 60, windowSeconds: 60 });
  const { success, data } = sendMessageBodySchema.safeParse(await readJsonBody(request));
  if (!success) {
    throw errors.invalidInput("The message is empty or too long.");
  }
  // Checked here for a plain 409, and again where the message is written (`prepare`).
  await withOwner(getDb(), userId, (tx) => assertNoBackgroundAnswer(tx, conversationId));
  if (activeReplies.isActive(conversationId)) {
    throw errors.conflict(
      "reply_in_progress",
      "A reply is already being written. Wait or stop it.",
    );
  }
  const { content, editMessageId } =
    "content" in data ? data : { content: undefined, editMessageId: undefined };
  // A throw while building the ports releases the conversation (audit B4).
  const body = activeReplies.claim(conversationId, (release) => {
    const { ports, stop } = portsFor({ userId, conversationId });
    return toEventStream(replyEvents(content, ports, editMessageId), stop, release);
  });
  return new Response(body, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
    },
  });
}

const safeJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};

/**
 * Hands the chat's unanswered message, or the latest reply's plan, to a background run; 202 with
 * the run's id.
 */
export async function backgroundReplyResponse(input: {
  request: Request;
  userId: string;
  id: string;
}): Promise<Response> {
  const { request, userId, id } = input;
  assertSameOrigin(request, getConfig().appUrl);
  const conversationId = validId(id);
  const db = getDb();
  await enforceRateLimit(db, { bucket: `chat-background:${userId}`, limit: 20, windowSeconds: 60 });
  if (activeReplies.isActive(conversationId)) {
    throw errors.conflict(
      "reply_in_progress",
      "A reply is already being written. Wait or stop it.",
    );
  }
  const text = await readLimitedText(request, MAX_JSON_BYTES);
  const { success, data } = backgroundBodySchema.safeParse(text === "" ? {} : safeJson(text));
  if (!success) {
    throw errors.invalidInput("The request is not valid.");
  }
  const { planMessageId } = data;
  const { embeddings } = createProviders(getConfig());
  const forPlan = planMessageId !== undefined;
  // Memory search calls the embedding provider, so it runs before the locking transaction (B6).
  const prepared = await withOwner(db, userId, (tx) =>
    prepareHandoff(tx, { userId, conversationId, embeddings, forPlan }),
  );
  const { runId, isNew } = await withOwner(db, userId, (tx) =>
    planMessageId === undefined
      ? startChatHandoff(tx, { userId, conversationId, prepared })
      : startPlanHandoff(tx, { userId, conversationId, prepared, messageId: planMessageId }),
  );
  if (isNew) {
    kickDispatcher();
  }
  return Response.json({ runId }, { status: 202 });
}
