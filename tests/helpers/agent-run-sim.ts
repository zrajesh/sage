/**
 * Simulated model and tools for background agent run tests: the model answers from a script, the
 * tool records every call it gets. Synthetic data only.
 */
import type { AgentPorts } from "@/server/agent/loop";
import type { ToolOutcome } from "@/server/modules/tools/service";
import type { RouteOutcome } from "@/server/platform/llm/router";
import type { ToolDefinition } from "@/server/platform/llm/types";

const LOOKUP = { id: "call-1", name: "lookup", arguments: { q: "synthetic" } };
/** The one tool the scripted model calls; a run must offer it, or the loop refuses the call. */
export const LOOKUP_TOOL: ToolDefinition = {
  name: "lookup",
  description: "Look up a record.",
  parameters: {},
};
const usage = { inputTokens: 10, outputTokens: 5 };

export const ASK_TOOL: RouteOutcome = {
  status: "ok",
  routeKey: "sim:standard",
  result: { text: "", toolCalls: [LOOKUP], usage, finishReason: "tool_calls" },
};
export const ANSWER: RouteOutcome = {
  status: "ok",
  routeKey: "sim:standard",
  result: { text: "Done.", toolCalls: [], usage, finishReason: "stop" },
};
export const OK_TOOL: ToolOutcome = { status: "ok", output: { found: 1 }, trust: "trusted" };

export const quotaUntil = (resetAt: Date): RouteOutcome => ({ status: "quota_exhausted", resetAt });

type ToolCallSeen = Parameters<AgentPorts["executeTool"]>[0];

/**
 * A scripted model (one outcome per call) and a recording tool. `modelCalls` counts model calls;
 * `toolCalls` holds every tool call received.
 */
export function simulate(
  outcomes: RouteOutcome[],
  runTool: (call: ToolCallSeen) => Promise<ToolOutcome> = () => Promise.resolve(OK_TOOL),
) {
  const modelCalls: number[] = [];
  const toolCalls: ToolCallSeen[] = [];
  const generate: AgentPorts["generate"] = () => {
    const next = outcomes[modelCalls.length];
    modelCalls.push(modelCalls.length);
    return next === undefined
      ? Promise.reject(new Error("script exhausted"))
      : Promise.resolve(next);
  };
  const executeTool = (call: ToolCallSeen): Promise<ToolOutcome> => {
    toolCalls.push(call);
    return runTool(call);
  };
  return { ports: { generate, executeTool }, modelCalls, toolCalls };
}
