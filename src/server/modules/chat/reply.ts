/**
 * Chat reply. Responsibility: store the owner's message, ask the model router for a reply using
 * the conversation history, and stream it as server-sent events. Failures become events, never a
 * dropped connection, and the owner's message is always kept. A stopped reply keeps its partial text.
 * Knowledge passages found for the message are supplied as labelled data; the reply's citations are
 * checked against them before anything is streamed or saved (KB-6). The passages never enter the
 * system prompt and the call offers no tools.
 * Public: replyEvents(input) yields ChatEvent values; modelMessages; toEventStream(events, onCancel).
 */
import type { Citation } from "@/contracts/chat";
import {
  citationsIn,
  knowledgeData,
  knowledgeRules,
  resolveCitations,
  type KnowledgeSource,
} from "@/server/modules/knowledge/service";
import { log } from "@/server/platform/http/logger";
import type { ChatMessage } from "@/server/platform/llm/types";
import type { ChatModel } from "@/server/platform/llm/chat-model";

export type ChatEvent =
  | { type: "user"; id: string }
  | { type: "delta"; text: string }
  | { type: "done"; id: string; citations: Citation[] }
  | { type: "stopped"; id: string | null; citations: Citation[] }
  | { type: "quota"; resetAt: string }
  | { type: "error"; message: string };

export type ReplyPorts = {
  model: ChatModel;
  /** Stores a new owner message (or none, when answering again) and returns the history. */
  prepare: (
    content: string | undefined,
    editMessageId?: string,
  ) => Promise<{
    id: string | undefined;
    history: ChatMessage[];
    memory: string;
    sources: KnowledgeSource[];
  }>;
  saveReply: (text: string, citations: Citation[]) => Promise<string>;
  /** Records the finished reply as a run for the activity list. Must not throw into the reply. */
  recordRun: (summary: RunOutcome) => Promise<void>;
  isStopped: () => boolean;
  pause: () => Promise<void>;
};

export type RunOutcome = {
  status: "completed" | "failed" | "cancelled" | "awaiting_quota";
  errorCode: string | null;
  model: { routeKey: string; tier: string; inputTokens: number; outputTokens: number } | null;
  latencyMs: number;
};

const CHUNK_CHARS = 12;
const SYSTEM_PROMPT = "You are Sage, a careful personal assistant. Answer clearly and briefly.";

function chunksOf(text: string): string[] {
  const chunks: string[] = [];
  for (let index = 0; index < text.length; index += CHUNK_CHARS) {
    chunks.push(text.slice(index, index + CHUNK_CHARS));
  }
  return chunks;
}

async function* streamText(
  reply: { text: string; citations: Citation[] },
  ports: ReplyPorts,
  record: (status: RunOutcome["status"]) => Promise<void>,
): AsyncGenerator<ChatEvent, void> {
  const { text, citations } = reply;
  let kept = "";
  for (const chunk of chunksOf(text)) {
    if (ports.isStopped()) {
      const keptCitations = citationsIn(kept, citations);
      const id = kept === "" ? null : await ports.saveReply(kept, keptCitations);
      await record("cancelled");
      yield { type: "stopped", id, citations: id === null ? [] : keptCitations };
      return;
    }
    kept += chunk;
    yield { type: "delta", text: chunk };
    await ports.pause();
  }
  const replyId = await ports.saveReply(text, citations);
  await record("completed");
  yield { type: "done", id: replyId, citations };
}

/**
 * The messages for the model. Instructions (and the owner's own memory) form the system prompt;
 * document passages are untrusted, so they go in their own data message just before the owner's
 * latest message and never into the system prompt (security rule: separation).
 */
export function modelMessages(input: {
  memory: string;
  sources: readonly KnowledgeSource[];
  history: readonly ChatMessage[];
}): ChatMessage[] {
  const { memory, sources, history } = input;
  const system = [SYSTEM_PROMPT, memory, knowledgeRules(sources)]
    .filter((part) => part !== "")
    .join("\n\n");
  const data = knowledgeData(sources);
  const lastOwner = history.findLastIndex(({ role }) => role === "user");
  const at = lastOwner < 0 ? history.length : lastOwner;
  const passages: ChatMessage[] = data === "" ? [] : [{ role: "user", content: data }];
  return [
    { role: "system", content: system },
    ...history.slice(0, at),
    ...passages,
    ...history.slice(at),
  ];
}

export async function* replyEvents(
  content: string | undefined,
  ports: ReplyPorts,
  editMessageId?: string,
): AsyncGenerator<ChatEvent, void> {
  const { id, history, memory, sources } = await ports.prepare(content, editMessageId);
  if (id !== undefined) {
    yield { type: "user", id };
  }
  const messages = modelMessages({ memory, sources, history });
  const started = Date.now();
  const outcome = await ports.model.generate(
    { tier: "standard", dataClass: "personal", messages, maxOutputTokens: 1500 },
    "interactive",
  );
  const { status } = outcome;
  switch (status) {
    case "ok": {
      const { result, routeKey } = outcome;
      const { usage, text } = result;
      const { inputTokens, outputTokens } = usage;
      const model = { routeKey, tier: "standard", inputTokens, outputTokens };
      yield* streamText(resolveCitations(text, sources), ports, async (status) => {
        await ports.recordRun({ status, errorCode: null, model, latencyMs: Date.now() - started });
      });
      return;
    }
    case "quota_exhausted": {
      const { resetAt } = outcome;
      await ports.recordRun({
        status: "awaiting_quota",
        errorCode: "quota_exhausted",
        model: null,
        latencyMs: Date.now() - started,
      });
      yield { type: "quota", resetAt: resetAt.toISOString() };
      return;
    }
    case "no_route":
    case "failed":
      await ports.recordRun({
        status: "failed",
        errorCode: status,
        model: null,
        latencyMs: Date.now() - started,
      });
      yield { type: "error", message: "Sage could not get a reply. Your message is saved." };
      return;
  }
}

const encoder = new TextEncoder();

function frame(event: ChatEvent): Uint8Array {
  return encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
}

/** Wraps events as a byte stream. Cancelling the stream (client Stop) is reported to the reply. */
export function toEventStream(
  events: AsyncGenerator<ChatEvent, void>,
  onCancel: () => void,
  onFinish: () => void = () => undefined,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await events.next();
        if (done) {
          onFinish();
          controller.close();
          return;
        }
        controller.enqueue(frame(value));
      } catch (error) {
        log("error", "chat.stream_failed", {
          causeName: error instanceof Error ? error.name : typeof error,
        });
        onFinish();
        controller.enqueue(frame({ type: "error", message: "Something went wrong. Try again." }));
        controller.close();
      }
    },
    async cancel() {
      onCancel();
      // Drain the rest so a stopped reply saves its partial text before the generator ends.
      try {
        let step = await events.next();
        while (step.done !== true) {
          step = await events.next();
        }
      } catch {
        // The stream is already closed; nothing more to report.
      } finally {
        onFinish();
      }
    },
  });
}
