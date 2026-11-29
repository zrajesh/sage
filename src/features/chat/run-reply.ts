/**
 * Runs one reply: posts the request, reads the event stream and reports progress through
 * callbacks. A stop (abort) keeps the partial text; a failure keeps the owner's message.
 * Public: runReply(input).
 */
import type { ChatStreamEvent } from "@/contracts/chat";
import { postMessage } from "./api";
import { readChatEvents } from "./sse";

export type Phase =
  | { kind: "idle" }
  | { kind: "streaming"; text: string }
  | { kind: "stopped" }
  | { kind: "failed"; message: string }
  | { kind: "quota"; resetAt: string };

export type ReplyHandlers = {
  onPhase: (phase: Phase) => void;
  onReply: (reply: { id: string | undefined; text: string }) => void;
};

const NO_REPLY = "Sage could not get a reply. Your message is saved.";

type Applied = { phase: Phase; text: string; reply?: { id: string | undefined; text: string } };

/** Pure step: what one stream event changes. */
export function applyEvent(event: ChatStreamEvent, text: string): Applied {
  const { type } = event;
  switch (type) {
    case "delta": {
      const next = text + event.text;
      return { phase: { kind: "streaming", text: next }, text: next };
    }
    case "done": {
      const { id } = event;
      return { phase: { kind: "idle" }, text, reply: { id, text } };
    }
    case "stopped": {
      const { id } = event;
      const reply = text === "" ? undefined : { id: id ?? undefined, text };
      return { phase: { kind: "stopped" }, text, ...(reply === undefined ? {} : { reply }) };
    }
    case "quota": {
      const { resetAt } = event;
      return { phase: { kind: "quota", resetAt }, text };
    }
    case "error": {
      const { message } = event;
      return { phase: { kind: "failed", message }, text };
    }
    case "user":
      return { phase: { kind: "streaming", text }, text };
  }
}

export async function runReply(input: {
  id: string;
  body: { content: string } | { regenerate: true };
  signal: AbortSignal;
  handlers: ReplyHandlers;
}): Promise<void> {
  const { id, body, signal, handlers } = input;
  const { onPhase, onReply } = handlers;
  onPhase({ kind: "streaming", text: "" });
  const response = await postMessage({ id, body, signal });
  if (response === undefined) {
    onPhase(signal.aborted ? { kind: "idle" } : { kind: "failed", message: NO_REPLY });
    return;
  }
  let text = "";
  try {
    for await (const event of readChatEvents(response)) {
      const { text: nextText, phase, reply } = applyEvent(event, text);
      text = nextText;
      onPhase(phase);
      if (reply !== undefined) onReply(reply);
    }
  } catch {
    if (!signal.aborted) {
      onPhase({ kind: "failed", message: "The connection dropped. Try again." });
      return;
    }
    if (text !== "") onReply({ id: undefined, text });
    onPhase({ kind: "stopped" });
  }
}
