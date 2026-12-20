/**
 * Runs one reply: posts the request, reads the event stream and reports progress through
 * callbacks. A stop (abort) keeps the partial text; a failure after the server took the message
 * keeps it. A send the server never took says so and reports it unsent, so Retry sends it again
 * instead of answering the previous message. Public: runReply(input).
 */
import type { ChatStreamEvent, Citation, Plan, ReplyUsage, ToolBlock } from "@/contracts/chat";
import { postMessage, type SendBody } from "./api";
import { readChatEvents } from "./sse";

export type Phase =
  | { kind: "idle" }
  | { kind: "streaming"; text: string }
  | { kind: "stopped" }
  | { kind: "reconnecting" }
  | { kind: "failed"; message: string }
  | { kind: "quota"; resetAt: string };

export type Reply = {
  id: string | undefined;
  text: string;
  citations: Citation[];
  tools: ToolBlock[];
  plan: Plan | null;
  usage: ReplyUsage | null;
};

export type ReplyHandlers = {
  onPhase: (phase: Phase) => void;
  /** The server stored the owner's message under this id. */
  onUser: (id: string) => void;
  onReply: (reply: Reply) => void;
  /** Reloads the saved history from the server; true when it worked. */
  onReload: () => Promise<boolean>;
};

const RELOAD_ATTEMPTS = 3;
const RELOAD_DELAY_MS = 800;

/** After a dropped stream the server keeps what was saved; ask for it again a few times. */
export async function reconnect(
  onReload: () => Promise<boolean>,
  delayMs: number,
): Promise<boolean> {
  for (let attempt = 0; attempt < RELOAD_ATTEMPTS; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    if (await onReload()) {
      return true;
    }
  }
  return false;
}

const NO_REPLY = "Sage could not get a reply. Your message is saved.";
const NOT_SENT = "Sage could not send your message. Try again.";

type Applied = { phase: Phase; text: string; reply?: Reply };

/** Pure step: what one stream event changes. */
export function applyEvent(event: ChatStreamEvent, text: string): Applied {
  const { type } = event;
  switch (type) {
    case "delta": {
      const next = text + event.text;
      return { phase: { kind: "streaming", text: next }, text: next };
    }
    case "done": {
      const { id, citations, tools, plan, usage } = event;
      return { phase: { kind: "idle" }, text, reply: { id, text, citations, tools, plan, usage } };
    }
    case "stopped": {
      const { id, citations, tools, plan, usage } = event;
      const isEmpty = text === "" && tools.length === 0;
      const reply = isEmpty
        ? undefined
        : { id: id ?? undefined, text, citations, tools, plan, usage };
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
  body: SendBody;
  signal: AbortSignal;
  handlers: ReplyHandlers;
}): Promise<{ isSent: boolean }> {
  const { id, body, signal, handlers } = input;
  const { onPhase, onUser, onReply } = handlers;
  onPhase({ kind: "streaming", text: "" });
  const response = await postMessage({ id, body, signal });
  if (response === undefined) {
    // Stopped before the reply began: still say so, as for a stop mid-reply. Otherwise the server
    // stored nothing (it saves the owner's message inside the stream).
    const message = "content" in body ? NOT_SENT : NO_REPLY;
    onPhase(signal.aborted ? { kind: "stopped" } : { kind: "failed", message });
    return { isSent: false };
  }
  let text = "";
  let isFinished = false;
  try {
    for await (const event of readChatEvents(response)) {
      const { text: nextText, phase, reply } = applyEvent(event, text);
      text = nextText;
      if (event.type === "user") {
        const { id: savedId } = event;
        onUser(savedId);
      }
      // done, stopped, quota and error end the reply; anything else means more is coming.
      isFinished = phase.kind !== "streaming";
      onPhase(phase);
      if (reply !== undefined) onReply(reply);
    }
  } catch {
    await endDropped({ text, signal, handlers });
    return { isSent: true };
  }
  // A stream that closed before saying how the reply ended was cut off, not finished.
  if (!isFinished) await endDropped({ text, signal, handlers });
  return { isSent: true };
}

/** A dropped stream: a stop keeps the partial text; otherwise reload what the server saved. */
async function endDropped(input: {
  text: string;
  signal: AbortSignal;
  handlers: ReplyHandlers;
}): Promise<void> {
  const { text, signal, handlers } = input;
  const { onPhase, onReply, onReload } = handlers;
  if (!signal.aborted) {
    onPhase({ kind: "reconnecting" });
    const isBack = await reconnect(onReload, RELOAD_DELAY_MS);
    onPhase(
      isBack ? { kind: "idle" } : { kind: "failed", message: "The connection dropped. Try again." },
    );
    return;
  }
  if (text !== "")
    onReply({ id: undefined, text, citations: [], tools: [], plan: null, usage: null });
  onPhase({ kind: "stopped" });
}
