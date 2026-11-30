/** Send-message endpoint: streams the reply as server-sent events. Public: sendMessageResponse. */
import { sendMessageBodySchema } from "@/contracts/chat";
import {
  appendMessage,
  getConversation,
  removeFromMessage,
} from "@/server/modules/conversations/service";
import { validId } from "@/server/modules/conversations/service";
import { recordRunSummary } from "@/server/modules/usage/service";
import { extractInBackground, retrievedContext } from "@/server/modules/memory/service";
import { knowledgeSources, type KnowledgeSource } from "@/server/modules/knowledge/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { log } from "@/server/platform/http/logger";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import type { ChatMessage } from "@/server/platform/llm/types";
import { openProjectNames } from "@/server/modules/projects/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { replyEvents, toEventStream, type ReplyPorts } from "./reply";
import { chatTools } from "./tools";
import { createProviders } from "@/server/platform/providers";
import { getChatModel } from "@/server/platform/llm/chat-model";

const HISTORY_LIMIT = 30;

/**
 * One reply at a time per conversation, so two tabs cannot interleave messages. Held in this
 * process (the app runs as one server process, ADR-016); it is released when the stream ends.
 */
const activeReplies = new Set<string>();
const PAUSE_MS = 15;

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
  const findSources = async (
    message: string,
    documentId: string | null,
  ): Promise<KnowledgeSource[]> =>
    // Its own transaction, so a failed search cannot abort the one that stored the message.
    await withOwner(db, userId, (tx) =>
      knowledgeSources(tx, { message, embeddings, documentId }),
    ).catch((error: unknown) => {
      log("error", "chat.knowledge_failed", {
        causeName: error instanceof Error ? error.name : typeof error,
      });
      return [];
    });
  const ports: ReplyPorts = {
    model: getChatModel(),
    prepare: async (content, editMessageId) => {
      const prepared = await withOwner(db, userId, async (tx) => {
        if (editMessageId !== undefined) {
          await removeFromMessage(tx, { conversationId, messageId: editMessageId });
        }
        const id =
          content === undefined
            ? undefined
            : await appendMessage(tx, { userId, conversationId, role: "user", content });
        const { messages, documentId } = await getConversation(tx, conversationId);
        const history: ChatMessage[] = messages
          .slice(-HISTORY_LIMIT)
          .map(({ role, content: text }) => ({ role, content: text }));
        ({ content: ownerText = "", id: ownerMessageId } =
          messages.findLast(({ role }) => role === "user") ?? {});
        const memory = await retrievedContext(tx, { userId, query: ownerText, embeddings });
        const projects = await openProjectNames(tx);
        return { id, history, memory, documentId, projects };
      });
      const { documentId, ...rest } = prepared;
      return { ...rest, sources: await findSources(ownerText, documentId) };
    },
    tools: () => chatTools({ db, userId, runId, messageId: ownerMessageId ?? runId, ownerText }),
    saveReply: async (content, citations, tools) => {
      const id = await withOwner(db, userId, (tx) =>
        appendMessage(tx, { userId, conversationId, role: "assistant", content, citations, tools }),
      );
      // Memory extraction runs after the reply is saved and never delays it.
      const source = { conversationId, messageId: ownerMessageId };
      extractInBackground({ userId, text: ownerText, origin: "owner", source });
      return id;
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
  const { success, data } = sendMessageBodySchema.safeParse(
    await request.json().catch(() => undefined),
  );
  if (!success) {
    throw errors.invalidInput("The message is empty or too long.");
  }
  await withOwner(getDb(), userId, (tx) => getConversation(tx, conversationId));
  if (activeReplies.has(conversationId)) {
    throw errors.conflict(
      "reply_in_progress",
      "A reply is already being written. Wait or stop it.",
    );
  }
  activeReplies.add(conversationId);
  const { ports, stop } = portsFor({ userId, conversationId });
  const { content, editMessageId } =
    "content" in data ? data : { content: undefined, editMessageId: undefined };
  const body = toEventStream(replyEvents(content, ports, editMessageId), stop, () => {
    activeReplies.delete(conversationId);
  });
  return new Response(body, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
    },
  });
}
