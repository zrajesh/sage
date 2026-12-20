/**
 * Chat reply. Responsibility: store the owner's message, ask the model router for a reply using
 * the conversation history, and stream it as server-sent events. Failures become events, never a
 * dropped connection, and the owner's message is always kept. A stopped reply keeps its partial text.
 * Knowledge passages found for the message are supplied as labelled data; the reply's citations are
 * checked against them before anything is streamed or saved (KB-6). The passages never enter the
 * system prompt. The call offers the chat tools (chat/tools.ts), tainted when passages were read;
 * when the model calls them, the reply is the tools' own confirmations, never its text (ADR-035).
 * The owner's message is classified first (AGT-1): the intent is recorded on the run and decides
 * whether the chat tools are offered (ADR-102).
 * Public: replyEvents(input) yields ChatEvent values; modelMessages; toEventStream(events, onCancel).
 */
import type { Citation, Plan, ReplyUsage, ToolBlock } from "@/contracts/chat";
import type { Intent } from "@/server/agent/intent";
import { PLAN_RULES, planRunRules } from "@/server/agent/plan";
import {
  citationsIn,
  knowledgeData,
  knowledgeDataClass,
  knowledgeRules,
  type KnowledgeSource,
} from "@/server/modules/knowledge/service";
import { replyUsageOf } from "@/server/modules/usage/service";
import { log } from "@/server/platform/http/logger";
import type { ChatMessage, ToolCall, ToolDefinition } from "@/server/platform/llm/types";
import type { ChatModel } from "@/server/platform/llm/chat-model";
import { classifiedTools, textAnswer } from "./reply-intent";
import { projectsData, type ToolRun } from "./tools";

export type ChatEvent =
  | { type: "user"; id: string }
  | { type: "delta"; text: string }
  | {
      type: "done";
      id: string;
      citations: Citation[];
      tools: ToolBlock[];
      plan: Plan | null;
      usage: ReplyUsage | null;
    }
  | {
      type: "stopped";
      id: string | null;
      citations: Citation[];
      tools: ToolBlock[];
      plan: Plan | null;
      usage: ReplyUsage | null;
    }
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
    /** The owner's own project names, so a task can name one of them. */
    projects: string[];
    /** True when the chat already read a sensitive document; the history may quote it. */
    isSensitive?: boolean;
    /** True for "Ask about this": the chat answers from one document. */
    isDocumentChat?: boolean;
    /** True when an earlier reply or run of the chat read untrusted content (audit S1). */
    isHistoryTainted?: boolean;
  }>;
  /** The tools offered to the model, and how one call runs (prepared after `prepare`). */
  tools: () => {
    definitions: ToolDefinition[];
    run: (call: ToolCall, isTainted: boolean) => Promise<ToolRun>;
  };
  saveReply: (reply: Omit<Reply, "usage">) => Promise<string>;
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
  /** Milliseconds until the reply's first words were sent; only when a model answered. */
  replyStartMs?: number;
  /** The reply's tool calls, ids and outcomes only, for the run's tool steps. */
  tools?: { toolId: string; outcome: ToolBlock["status"]; durationMs: number }[];
  isTainted?: boolean;
  /** The classified intent of the owner's message (AGT-1). */
  intent?: Intent;
};

const CHUNK_CHARS = 12;
/** A reply runs at most this many tool calls; the rest are ignored. */
const MAX_TOOL_CALLS = 3;
const SYSTEM_PROMPT = "You are Sage, a careful personal assistant. Answer clearly and briefly.";

function chunksOf(text: string): string[] {
  const chunks: string[] = [];
  for (let index = 0; index < text.length; index += CHUNK_CHARS) {
    chunks.push(text.slice(index, index + CHUNK_CHARS));
  }
  return chunks;
}

export type Reply = {
  text: string;
  citations: Citation[];
  tools: ToolBlock[];
  plan: Plan | null;
  usage: ReplyUsage | null;
};

async function* streamText(
  reply: Reply,
  ports: ReplyPorts,
  record: (status: RunOutcome["status"]) => Promise<void>,
): AsyncGenerator<ChatEvent, void> {
  const { text, citations, tools, plan, usage } = reply;
  let kept = "";
  for (const chunk of chunksOf(text)) {
    if (ports.isStopped()) {
      const keptCitations = citationsIn(kept, citations);
      // Tools already ran, so their blocks are kept with whatever text was shown.
      const isEmpty = kept === "" && tools.length === 0;
      const id = isEmpty
        ? null
        : await ports.saveReply({ text: kept, citations: keptCitations, tools, plan });
      await record("cancelled");
      yield {
        ...{ type: "stopped", id, citations: id === null ? [] : keptCitations, tools },
        ...{ plan: id === null ? null : plan, usage: id === null ? null : usage },
      };
      return;
    }
    kept += chunk;
    yield { type: "delta", text: chunk };
    await ports.pause();
  }
  const replyId = await ports.saveReply({ text, citations, tools, plan });
  await record("completed");
  yield { type: "done", id: replyId, citations, tools, plan, usage };
}

/** Runs the model's tool calls one by one; the reply is their confirmations. */
async function toolReply(
  calls: readonly ToolCall[],
  run: (call: ToolCall) => Promise<ToolRun>,
): Promise<Omit<Reply, "usage">> {
  const runs: ToolRun[] = [];
  for (const call of calls.slice(0, MAX_TOOL_CALLS)) {
    runs.push(await run(call));
  }
  return {
    text: runs.map(({ text }) => text).join("\n\n"),
    citations: [],
    tools: runs.map(({ block }) => block),
    plan: null,
  };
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
  projects?: readonly string[];
  /** A complex request (AGT-3): the model is asked for a plan before its answer. */
  needsPlan?: boolean;
  /** A plan the owner sent to the background: the run carries it out (ADR-104). */
  planToRun?: Plan | undefined;
}): ChatMessage[] {
  const { memory, sources, history, projects = [], needsPlan = false, planToRun } = input;
  const planRules =
    planToRun === undefined ? (needsPlan ? PLAN_RULES : "") : planRunRules(planToRun);
  const system = [SYSTEM_PROMPT, planRules, memory, projectsData(projects), knowledgeRules(sources)]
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

/** The reply's tool calls as run steps: ids, outcomes and durations only. */
function toolSteps(tools: readonly ToolBlock[]): NonNullable<RunOutcome["tools"]> {
  return tools.map(({ toolId, status: outcome, durationMs }) => ({ toolId, outcome, durationMs }));
}

export async function* replyEvents(
  content: string | undefined,
  ports: ReplyPorts,
  editMessageId?: string,
): AsyncGenerator<ChatEvent, void> {
  const prepared = await ports.prepare(content, editMessageId);
  const { id, history, memory, sources, projects } = prepared;
  const { isSensitive = false, isDocumentChat = false, isHistoryTainted = false } = prepared;
  if (id !== undefined) {
    yield { type: "user", id };
  }
  const { intent, isComplex, tools, run } = classifiedTools(history, isDocumentChat, ports);
  const messages = modelMessages({ memory, sources, history, projects, needsPlan: isComplex });
  // Document passages are untrusted: a reply that reads them is tainted, so tools that can send
  // data out would need approval (security 06, taint rules). Chat tools only change Sage itself.
  // A chat whose earlier replies read untrusted content stays tainted: those words are in history.
  const isTainted = isHistoryTainted || sources.length > 0;
  const started = Date.now();
  const outcome = await ports.model.generate(
    {
      tier: "standard",
      dataClass: isSensitive ? "sensitive" : knowledgeDataClass(sources),
      messages,
      ...tools,
      maxOutputTokens: 1500,
    },
    "interactive",
  );
  const { status } = outcome;
  switch (status) {
    case "ok": {
      const { result, routeKey } = outcome;
      const { usage: spent, text, toolCalls } = result;
      const { inputTokens, outputTokens } = spent;
      const model = { routeKey, tier: "standard", inputTokens, outputTokens };
      // What the conversation shows: the model that answered and the quota it used (CHAT-10).
      const usage = replyUsageOf([{ routeKey, tokens: inputTokens + outputTokens }]);
      const answer =
        toolCalls.length > 0
          ? await toolReply(toolCalls, (call) => run(call, isTainted))
          : textAnswer(text, sources, isComplex);
      const reply = { ...answer, usage };
      // The reply's first words go out with the first streamed chunk, right after this point.
      const replyStartMs = Date.now() - started;
      yield* streamText(reply, ports, async (status) => {
        await ports.recordRun({
          status,
          errorCode: null,
          model,
          latencyMs: Date.now() - started,
          replyStartMs,
          tools: toolSteps(reply.tools),
          isTainted,
          intent,
        });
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
        intent,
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
        intent,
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
