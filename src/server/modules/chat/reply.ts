/**
 * Chat reply. Responsibility: store the owner's message, ask the model router for a reply using
 * the conversation history, and stream it as server-sent events. Failures become events, never a
 * dropped connection, and the owner's message is always kept. A stopped reply keeps its partial text.
 * Public: replyEvents(input) yields ChatEvent values; toEventStream(events, onCancel).
 */
import { log } from "@/server/platform/http/logger";
import type { ChatMessage } from "@/server/platform/llm/types";
import type { ChatModel } from "./runtime";

export type ChatEvent =
  | { type: "user"; id: string }
  | { type: "delta"; text: string }
  | { type: "done"; id: string }
  | { type: "stopped"; id: string | null }
  | { type: "quota"; resetAt: string }
  | { type: "error"; message: string };

export type ReplyPorts = {
  model: ChatModel;
  /** Stores a new owner message (or none, when answering again) and returns the history. */
  prepare: (
    content: string | undefined,
    editMessageId?: string,
  ) => Promise<{ id: string | undefined; history: ChatMessage[]; memory: string }>;
  saveReply: (text: string) => Promise<string>;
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
  text: string,
  ports: ReplyPorts,
  record: (status: RunOutcome["status"]) => Promise<void>,
): AsyncGenerator<ChatEvent, void> {
  let kept = "";
  for (const chunk of chunksOf(text)) {
    if (ports.isStopped()) {
      const id = kept === "" ? null : await ports.saveReply(kept);
      await record("cancelled");
      yield { type: "stopped", id };
      return;
    }
    kept += chunk;
    yield { type: "delta", text: chunk };
    await ports.pause();
  }
  const replyId = await ports.saveReply(text);
  await record("completed");
  yield { type: "done", id: replyId };
}

export async function* replyEvents(
  content: string | undefined,
  ports: ReplyPorts,
  editMessageId?: string,
): AsyncGenerator<ChatEvent, void> {
  const { id, history, memory } = await ports.prepare(content, editMessageId);
  if (id !== undefined) {
    yield { type: "user", id };
  }
  const system = memory === "" ? SYSTEM_PROMPT : `${SYSTEM_PROMPT}\n\n${memory}`;
  const messages: ChatMessage[] = [{ role: "system", content: system }, ...history];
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
      yield* streamText(text, ports, async (status) => {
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
