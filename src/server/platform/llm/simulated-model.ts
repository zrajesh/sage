/**
 * Simulated model provider: deterministic, offline, scriptable.
 * Responsibility: stand in for Groq, Cloudflare and others in tests and unattended builds,
 * including tool calls, streaming and injected failures (rate limits, timeouts, bad output).
 * Public: createSimulatedModel(options). Behaviour is chosen by a script of steps consumed in
 * order; when the script is empty it replies with a fixed echo of the last user message, and when
 * a message holds labelled passages (<passage id="S1" …>) it quotes the first one and cites
 * its label, like a real model answering from documents. A request that offers `tasks.create`
 * for a message that reads as a task gets one task call (simulated-tasks.ts), and the research
 * prompts get well-formed research answers (simulated-research.ts), the shopping prompts criteria
 * and quoted opinions (simulated-shopping.ts), and the engineering prompt a
 * checked-citation answer (simulated-engineering.ts). Guard-tier screening requests are answered
 * by simulated-guard.ts without using a scripted step.
 */
import { ProviderError, ProviderTimeoutError, RateLimitError } from "../errors";
import { simulatedEngineeringReply } from "./simulated-engineering";
import { simulatedGuardReply } from "./simulated-guard";
import { simulatedPlanBlock } from "./simulated-plan";
import { simulatedSummaryReply } from "./simulated-summary";
import { simulatedResearchReply } from "./simulated-research";
import { simulatedShoppingReply } from "./simulated-shopping";
import { simulatedTaskCall } from "./simulated-tasks";
import type { ModelProvider, ModelRequest, ModelResult, ModelStreamEvent, ToolCall } from "./types";

/** One scripted behaviour. Only the fields that belong to the chosen kind are read. */
export type SimulatedStep = {
  kind: "text" | "tool_calls" | "rate_limit" | "timeout" | "error";
  text?: string | undefined;
  calls?: ToolCall[] | undefined;
  retryAfterSeconds?: number | undefined;
  message?: string | undefined;
};

type Options = { id?: string; script?: SimulatedStep[] };

const CHARS_PER_TOKEN = 4;
const STREAM_CHUNK_WORDS = 3;

/** Rough token estimate shared by the simulator and quota tests. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

function inputTokens(request: ModelRequest): number {
  return request.messages.reduce((sum, { content }) => sum + estimateTokens(content), 0);
}

function lastUserText(request: ModelRequest): string {
  const lastUser = request.messages.findLast(({ role }) => role === "user");
  return lastUser?.content ?? "";
}

const PASSAGE = /<passage id="(S\d{1,2})"[^>]*>\n([\s\S]*?)\n<\/passage>/;

function echoReply(request: ModelRequest): string {
  const echo = `Simulated reply to: ${lastUserText(request)}`;
  const data = request.messages.find(({ content }) => PASSAGE.test(content))?.content ?? "";
  const [, label, body = ""] = PASSAGE.exec(data) ?? [];
  // The first line that is not a heading reads like the passage's main statement.
  const lines = body.split("\n").map((line) => line.trim());
  const quote = lines.find((line) => line !== "" && !line.startsWith("#")) ?? lines[0];
  if (label === undefined || quote === undefined || quote === "") {
    return echo;
  }
  return `${echo}\n\nFrom your documents: ${quote} [${label}]`;
}

function failureFor(step: SimulatedStep): ProviderError | undefined {
  const { kind, retryAfterSeconds = 1, message = "Simulated provider error" } = step;
  switch (kind) {
    case "rate_limit":
      return new RateLimitError("Simulated rate limit", retryAfterSeconds);
    case "timeout":
      return new ProviderTimeoutError("Simulated timeout");
    case "error":
      return new ProviderError("provider_error", message, false);
    case "text":
    case "tool_calls":
      return undefined;
  }
}

function resultFor(step: SimulatedStep, request: ModelRequest): ModelResult {
  const { kind, calls = [], text = "" } = step;
  const input = inputTokens(request);
  if (kind === "tool_calls") {
    return {
      text: "",
      toolCalls: calls,
      usage: { inputTokens: input, outputTokens: 10 * calls.length },
      finishReason: "tool_calls",
    };
  }
  const outputTokens = estimateTokens(text);
  const isTruncated = outputTokens > request.maxOutputTokens;
  const kept = isTruncated ? text.slice(0, request.maxOutputTokens * CHARS_PER_TOKEN) : text;
  return {
    text: kept,
    toolCalls: [],
    usage: { inputTokens: input, outputTokens: Math.min(outputTokens, request.maxOutputTokens) },
    finishReason: isTruncated ? "length" : "stop",
  };
}

/** Research, shopping, engineering and summary prompts get well-formed answers; anything else is echoed. */
function scriptedReply(request: ModelRequest): string {
  return (
    simulatedResearchReply(request) ??
    simulatedShoppingReply(request) ??
    simulatedEngineeringReply(request) ??
    simulatedSummaryReply(request) ??
    echoReply(request)
  );
}

export function createSimulatedModel({
  id = "simulated",
  script = [],
}: Options = {}): ModelProvider {
  const pending = [...script];

  function nextStep(request: ModelRequest): SimulatedStep {
    if (request.dataClass === "secret") {
      throw new ProviderError("secret_rejected", "Secret data is never sent to a model", false);
    }
    // Screening is never scripted: it answers at once, so scripted runs keep their order.
    const guard = simulatedGuardReply(request);
    if (guard !== undefined) {
      return { kind: "text", text: guard };
    }
    const taskCall = simulatedTaskCall(request);
    const plan = simulatedPlanBlock(request);
    const text =
      plan === undefined ? scriptedReply(request) : `${plan}\n\n${scriptedReply(request)}`;
    const unscripted: SimulatedStep =
      taskCall === undefined ? { kind: "text", text } : { kind: "tool_calls", calls: [taskCall] };
    return pending.shift() ?? unscripted;
  }

  function generate(request: ModelRequest): Promise<ModelResult> {
    try {
      const step = nextStep(request);
      const failure = failureFor(step);
      return failure ? Promise.reject(failure) : Promise.resolve(resultFor(step, request));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  async function* stream(request: ModelRequest): AsyncGenerator<ModelStreamEvent> {
    const { text, toolCalls, usage, finishReason } = await generate(request);
    const words = text.split(/(?<=\s)/);
    for (let index = 0; index < words.length; index += STREAM_CHUNK_WORDS) {
      yield { type: "text", delta: words.slice(index, index + STREAM_CHUNK_WORDS).join("") };
    }
    for (const call of toolCalls) {
      yield { type: "tool_call", call };
    }
    yield { type: "done", usage, finishReason };
  }

  return { id, generate, stream };
}
