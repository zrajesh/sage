/** Agent run state and results (architecture 04, section 5). State is plain data so any driver can resume it. */
import type {
  ChatMessage,
  DataClass,
  ToolCall,
  ToolDefinition,
} from "@/server/platform/llm/types";

export type AgentLimits = {
  maxIterations: number;
  maxToolCalls: number;
  wallTimeMs: number;
  maxIdenticalCalls: number;
};

export const CHAT_LIMITS: AgentLimits = {
  maxIterations: 8,
  maxToolCalls: 12,
  wallTimeMs: 120_000,
  maxIdenticalCalls: 2,
};

export const BACKGROUND_LIMITS: AgentLimits = {
  maxIterations: 40,
  maxToolCalls: 80,
  wallTimeMs: 6 * 60 * 60 * 1000,
  maxIdenticalCalls: 2,
};

/** Facts about what each tool call did, so the final report comes from results, not the model's claim. */
export type ToolSummary = { toolId: string; status: string };

export type RunState = {
  runId: string;
  userId: string;
  messages: ChatMessage[];
  iteration: number;
  toolCallCount: number;
  isTainted: boolean;
  /** True only when the owner explicitly asked for this run's drafts or actions (ACT-1, ACT-2). */
  explicitRequest: boolean;
  /** Calls the model requested that have not run yet. The head may be waiting for approval. */
  pending: ToolCall[];
  /** Counts of identical calls, keyed by tool and canonical arguments. */
  callCounts: Record<string, number>;
  summaries: ToolSummary[];
  /** Wall time already spent in earlier slices of this run. */
  elapsedMs: number;
  /** The data class of everything the run reads; every model call is routed by it. */
  dataClass: DataClass;
};

export type AgentOutcome =
  | { status: "completed"; text: string }
  | { status: "awaiting_approval"; toolId: string }
  | { status: "awaiting_quota"; resetAt: Date }
  | { status: "handoff" }
  | { status: "limit_reached"; limit: "iterations" | "tool_calls" | "wall_time" }
  | { status: "cancelled" }
  | { status: "failed"; reason: string };

export type AgentRunInput = {
  state: RunState;
  tools: ToolDefinition[];
  limits: AgentLimits;
  priority: "interactive" | "background";
};

export function newRunState(input: {
  runId: string;
  userId: string;
  messages: ChatMessage[];
  explicitRequest?: boolean;
  dataClass?: DataClass;
}): RunState {
  const { explicitRequest = false, dataClass = "personal" } = input;
  return {
    ...input,
    explicitRequest,
    dataClass,
    iteration: 0,
    toolCallCount: 0,
    isTainted: false,
    pending: [],
    callCounts: {},
    summaries: [],
    elapsedMs: 0,
  };
}
