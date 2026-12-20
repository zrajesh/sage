/** Agent run state and results (architecture 04, section 5). State is plain data so any driver can resume it. */
import type { ChatMessage, DataClass, ToolCall, ToolDefinition } from "@/server/platform/llm/types";

/** Capability profiles (ADR-085); the tools and limits of each are in profiles.ts. */
export const PROFILE_IDS = ["general", "research", "engineering", "planning"] as const;
export type ProfileId = (typeof PROFILE_IDS)[number];

/** Delegation depth limit: a run the owner started is at 0, its sub-run at 1, and no deeper. */
export const MAX_RUN_DEPTH = 1;
/** At most this many tools are remembered as untrusted reads (the approval column allows 20). */
export const MAX_UNTRUSTED_READS = 20;

export type AgentLimits = {
  maxIterations: number;
  maxToolCalls: number;
  wallTimeMs: number;
  maxIdenticalCalls: number;
  /** How many failed steps the run may revise its plan after (ADV-5, ADR-090). */
  maxPlanRevisions: number;
};

export const CHAT_LIMITS: AgentLimits = {
  maxIterations: 8,
  maxToolCalls: 12,
  wallTimeMs: 120_000,
  maxIdenticalCalls: 2,
  maxPlanRevisions: 2,
};

export const BACKGROUND_LIMITS: AgentLimits = {
  maxIterations: 40,
  maxToolCalls: 80,
  wallTimeMs: 6 * 60 * 60 * 1000,
  maxIdenticalCalls: 2,
  maxPlanRevisions: 4,
};

/** Facts about what each tool call did, so the final report comes from results, not the model's claim. */
export type ToolSummary = { toolId: string; status: string };

/** A failed step the run revised its plan after: the call that failed and the calls left unrun. */
export type PlanRevision = { iteration: number; toolId: string; status: string; notRun: string[] };

export type RunState = {
  runId: string;
  userId: string;
  messages: ChatMessage[];
  iteration: number;
  toolCallCount: number;
  isTainted: boolean;
  /**
   * Tools whose untrusted output the run has read, each once in the order first read; an approval
   * request shows them (security 4). A sub-run starts with its parent's.
   */
  untrustedReads: string[];
  /**
   * Of those, the tools whose output the guard tier flagged as a likely injection (security 4
   * rule 7, ADR-142): a signal for the approval card, never a barrier. A sub-run starts with its
   * parent's.
   */
  flaggedReads: string[];
  /** True only when the owner explicitly asked for this run's drafts or actions (ACT-1, ACT-2). */
  explicitRequest: boolean;
  /**
   * Acting tools the owner's own message asks for, each counted as an explicit request for that
   * tool only (ACT-1, ACT-2). Derived from the owner's words when the run starts, never from the model.
   */
  requestedTools: string[];
  /**
   * Web addresses the owner wrote, taken from their own messages when the run starts, never from
   * the model; once tainted, the run may open only these (ADR-171). A sub-run starts with its parent's.
   */
  ownerUrls: string[];
  /** Calls the model requested that have not run yet. The head may be waiting for approval. */
  pending: ToolCall[];
  /** Counts of identical calls, keyed by tool and canonical arguments. */
  callCounts: Record<string, number>;
  summaries: ToolSummary[];
  /** Every failed step so far, oldest first; their count is checked against maxPlanRevisions. */
  revisions: PlanRevision[];
  /** Wall time already spent in earlier slices of this run. */
  elapsedMs: number;
  /** The data class of everything the run reads; every model call is routed by it. */
  dataClass: DataClass;
  /** The capability profile: which offered tools the run may use, and its limits. */
  profile: ProfileId;
  /** 0 for a run the owner started, 1 for a sub-run it delegated to. */
  depth: number;
  /** A sub-run's limits, cut to what its parent had left; absent means the profile's own. */
  limits?: AgentLimits;
};

export type AgentOutcome =
  | { status: "completed"; text: string }
  | { status: "awaiting_approval"; toolId: string }
  /**
   * Waiting until `resetAt`: for model quota, or, with reason "rate_limited", for a connected
   * service's rate limit to reset before the same tool call runs again (ADR-122).
   */
  | { status: "awaiting_quota"; resetAt: Date; reason?: "rate_limited" }
  /** The head call started a sub-run; the run resumes when the sub-run ends. */
  | { status: "awaiting_subrun"; subRunId: string }
  | { status: "handoff" }
  | {
      status: "limit_reached";
      limit: "iterations" | "tool_calls" | "wall_time" | "plan_revisions";
    }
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
  requestedTools?: string[];
  ownerUrls?: string[];
  dataClass?: DataClass;
  profile?: ProfileId;
  depth?: number;
  limits?: AgentLimits;
  /** Untrusted sources the run starts from (a chat that already read some): it starts tainted. */
  taintedBy?: string[];
}): RunState {
  const { explicitRequest = false, dataClass = "personal", profile = "general", depth = 0 } = input;
  const { requestedTools = [], ownerUrls = [], taintedBy = [], ...rest } = input;
  return {
    ...rest,
    explicitRequest,
    requestedTools,
    ownerUrls,
    dataClass,
    profile,
    depth,
    iteration: 0,
    toolCallCount: 0,
    isTainted: taintedBy.length > 0,
    untrustedReads: [...new Set(taintedBy)],
    flaggedReads: [],
    pending: [],
    callCounts: {},
    summaries: [],
    revisions: [],
    elapsedMs: 0,
  };
}
