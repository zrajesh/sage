/**
 * Agent loop. Responsibility: drive model and tool steps for one run within limits, checkpoint
 * after every step, honour cancellation, pause for approval or quota, and hand long work off.
 * A connected service's rate limit pauses background work until it resets and then runs the same
 * call again (at most MAX_RATE_LIMIT_WAITS times per call); an interactive run tells the model when
 * the owner can try again (PRD INT, ADR-122).
 * Public: createAgentLoop(ports).run(input).
 * The model proposes; this code decides: every tool call goes through the executor, which checks
 * permissions, approvals and taint. State is immutable plain data, so any driver can resume a run
 * from its last checkpoint.
 */
import { canonicalJson } from "@/server/platform/crypto/action-hash";
import type { RouteOutcome } from "@/server/platform/llm/router";
import {
  DATA_CLASSES,
  type DataClass,
  type ModelRequest,
  type ToolCall,
} from "@/server/platform/llm/types";
import type { ToolOutcome } from "@/server/modules/tools/service";
import { FLAGGED_NOTE, isFlaggedResult, outputBody, type ScreenPort } from "./screening";
import { isFailedStatus, isOutOfRevisions, reviseAfterFailure, revisionNote } from "./revision";
import {
  MAX_UNTRUSTED_READS,
  type AgentLimits,
  type AgentOutcome,
  type AgentRunInput,
  type RunState,
} from "./types";

type Priority = "interactive" | "background";

/** The head call handed work to a sub-run (delegation); the run waits for it without moving on. */
export type SubRunStarted = { status: "awaiting_subrun"; subRunId: string };

/**
 * The head call's sub-run has ended: its report, plus the iterations and tool calls it used, which
 * count against this run's limits too, so a delegating run never spends more than it had (ADR-132).
 */
export type SubRunEnded = Extract<ToolOutcome, { status: "ok" }> & {
  spent: { iterations: number; toolCalls: number };
};

export type AgentPorts = {
  generate: (request: ModelRequest, priority: Priority) => Promise<RouteOutcome>;
  executeTool: (call: {
    userId: string;
    runId: string;
    toolId: string;
    rawInput: unknown;
    idempotencyKey: string;
    isTainted: boolean;
    explicitRequest: boolean;
    /** The tools whose untrusted output the run has read, for an approval request to show. */
    untrustedReads: readonly string[];
    /** Of those, the tools whose output screening flagged as a likely injection (ADR-142). */
    flaggedReads: readonly string[];
    /** Web addresses the owner wrote; a tainted run opens only these (ADR-171). */
    ownerUrls: readonly string[];
  }) => Promise<ToolOutcome | SubRunStarted | SubRunEnded>;
  /**
   * Screens one untrusted result on the guard tier (security 4 rule 7, ADR-142); a signal only.
   * Without it, nothing is screened.
   */
  screen?: ScreenPort;
  checkpoint: (state: RunState) => Promise<void>;
  isCancelRequested: (runId: string) => Promise<boolean>;
  nowMs: () => number;
};

/** One step: the new state, and an outcome when the run must stop. */
type Step = { state: RunState; stop: AgentOutcome | undefined };

const MAX_OUTPUT_TOKENS = 1500;
const MAX_TOOLS_OFFERED = 8;
/** Waits for one call's rate limit before it counts as failed, so a stuck limit cannot park a run. */
export const MAX_RATE_LIMIT_WAITS = 3;

const UNKNOWN_OUTCOME_NOTE =
  "This action may or may not have happened. Do not try it again; ask the owner to check.";

const OWNER_URL_NOTE =
  "After reading untrusted content, only addresses the owner wrote can be opened, exactly as written. Ask the owner for the address.";

/** The run as it stands when a call fails, and its limits. */
type FailureContext = { state: RunState; limits: AgentLimits };

/** A failed call's result as the model sees it, with the instruction to revise the plan. */
function failureMessage(fields: Record<string, string>, context: FailureContext) {
  const { state, limits } = context;
  const revise = revisionNote(state.revisions.length + 1, limits);
  return JSON.stringify({ ...fields, revise });
}

/** Wraps untrusted tool output as delimited data, never as instructions. */
function toolMessage(toolName: string, outcome: ToolOutcome, context: FailureContext): string {
  const { status } = outcome;
  if (status === "ok") {
    const { output, trust } = outcome;
    const body = outputBody(output);
    return trust === "untrusted" ? `<untrusted_data>${body}</untrusted_data>` : body;
  }
  if (status === "outcome_unknown") {
    // Architecture 07, unknown outcome: never retried blindly; the owner checks.
    const fields = { error: status, tool: toolName, note: UNKNOWN_OUTCOME_NOTE };
    return failureMessage(fields, context);
  }
  if (status === "rate_limited") {
    const { retryAfterSeconds } = outcome;
    const minutes = String(Math.max(1, Math.ceil(retryAfterSeconds / 60)));
    const note = `The service is limiting requests; nothing was done. Tell the owner they can try again in ${minutes} minute(s).`;
    return failureMessage({ error: status, tool: toolName, note }, context);
  }
  if (status === "refused" && outcome.reason === "url_not_from_owner") {
    return failureMessage({ error: status, tool: toolName, note: OWNER_URL_NOTE }, context);
  }
  return failureMessage({ error: status, tool: toolName }, context);
}

function isUntrustedResult(outcome: ToolOutcome): boolean {
  const { status } = outcome;
  if (status !== "ok") {
    return false;
  }
  const { trust } = outcome;
  return trust === "untrusted";
}

/** `reads` with `toolId` added when `isRead`: each tool once, in the order first read, capped. */
function addedRead(reads: string[], toolId: string, isRead: boolean): string[] {
  if (!isRead || reads.includes(toolId) || reads.length >= MAX_UNTRUSTED_READS) {
    return reads;
  }
  return [...reads, toolId];
}

/** The run's data class after reading `outcome`: raised, never lowered (architecture 04). */
function raisedDataClass(current: DataClass, outcome: ToolOutcome): DataClass {
  if (outcome.status !== "ok") {
    return current;
  }
  const { dataClass } = outcome;
  if (dataClass === undefined) {
    return current;
  }
  return DATA_CLASSES.indexOf(dataClass) > DATA_CLASSES.indexOf(current) ? dataClass : current;
}

function withoutHead(state: RunState): RunState {
  const [, ...rest] = state.pending;
  return { ...state, pending: rest };
}

type Refusal = "repeated_call_blocked" | "tool_not_offered";

/** Answers the head call with a refusal; nothing runs, the model sees why and revises its plan. */
function refused(context: FailureContext, call: ToolCall, error: Refusal): Step {
  const { id, name } = call;
  const { state } = context;
  const { messages, summaries } = state;
  const content = failureMessage({ error }, context);
  const next = {
    ...withoutHead(state),
    messages: [...messages, { role: "tool" as const, toolCallId: id, content }],
    summaries: [...summaries, { toolId: name, status: error }],
  };
  return { state: reviseAfterFailure(next, { toolId: name, status: error }), stop: undefined };
}

/** The tools the model is shown. A call to any other tool is refused (capability profiles, ADR-085). */
function offeredTools(input: AgentRunInput) {
  return input.tools.slice(0, MAX_TOOLS_OFFERED);
}

/**
 * Background work waits for a rate limit to reset, keeping the call at the head so it runs again
 * with the same idempotency key; undefined once the call has waited MAX_RATE_LIMIT_WAITS times.
 */
function rateLimitWait(
  ports: AgentPorts,
  state: RunState,
  wait: { callKey: string; retryAfterSeconds: number },
): Step | undefined {
  const { callKey, retryAfterSeconds } = wait;
  const { callCounts } = state;
  const waitKey = `rate_limit_wait:${callKey}`;
  const waits = callCounts[waitKey] ?? 0;
  if (waits >= MAX_RATE_LIMIT_WAITS) {
    return undefined;
  }
  const resetAt = new Date(ports.nowMs() + retryAfterSeconds * 1000);
  return {
    state: { ...state, callCounts: { ...callCounts, [waitKey]: waits + 1 } },
    stop: { status: "awaiting_quota", resetAt, reason: "rate_limited" },
  };
}

/** What an ended sub-run used; nothing for any other outcome. */
function spentBySubRun(outcome: ToolOutcome | SubRunEnded): SubRunEnded["spent"] {
  return "spent" in outcome ? outcome.spent : { iterations: 0, toolCalls: 0 };
}

async function stepTool(ports: AgentPorts, input: AgentRunInput): Promise<Step> {
  const { state, limits, priority } = input;
  const { maxToolCalls, maxIdenticalCalls } = limits;
  const { pending, toolCallCount, callCounts, messages, summaries, userId, runId, isTainted } =
    state;
  const { explicitRequest, requestedTools, dataClass: runDataClass, untrustedReads } = state;
  const { flaggedReads, ownerUrls } = state;
  const [call] = pending;
  if (call === undefined) {
    return { state, stop: undefined };
  }
  if (toolCallCount >= maxToolCalls) {
    return { state, stop: { status: "limit_reached", limit: "tool_calls" } };
  }
  const { id, name, arguments: args } = call;
  if (!offeredTools(input).some((tool) => tool.name === name)) {
    return refused({ state, limits }, call, "tool_not_offered");
  }
  const key = `${name}:${canonicalJson(args)}`;
  const repeats = callCounts[key] ?? 0;
  if (repeats >= maxIdenticalCalls) {
    return refused({ state, limits }, call, "repeated_call_blocked");
  }
  const outcome = await ports.executeTool({
    userId,
    runId,
    toolId: name,
    rawInput: args,
    idempotencyKey: `${runId}:${state.iteration}:${summaries.length}`,
    isTainted,
    explicitRequest: explicitRequest || requestedTools.includes(name),
    untrustedReads,
    flaggedReads,
    ownerUrls,
  });
  if (outcome.status === "needs_approval") {
    return { state, stop: { status: "awaiting_approval", toolId: name } };
  }
  if (outcome.status === "awaiting_subrun") {
    const { subRunId } = outcome;
    return { state, stop: { status: "awaiting_subrun", subRunId } };
  }
  if (outcome.status === "rate_limited" && priority === "background") {
    const { retryAfterSeconds } = outcome;
    const wait = rateLimitWait(ports, state, { callKey: key, retryAfterSeconds });
    if (wait !== undefined) {
      return wait;
    }
  }
  const { iterations, toolCalls } = spentBySubRun(outcome);
  const dataClass = raisedDataClass(runDataClass, outcome);
  const isFlagged = await isFlaggedResult(ports.screen, { outcome, dataClass, priority });
  const content = toolMessage(name, outcome, { state, limits });
  const next: RunState = {
    ...withoutHead(state),
    iteration: state.iteration + iterations,
    callCounts: { ...callCounts, [key]: repeats + 1 },
    toolCallCount: toolCallCount + 1 + toolCalls,
    isTainted: isTainted || isUntrustedResult(outcome),
    untrustedReads: addedRead(untrustedReads, name, isUntrustedResult(outcome)),
    flaggedReads: addedRead(flaggedReads, name, isFlagged),
    dataClass,
    messages: [
      ...messages,
      {
        role: "tool",
        toolCallId: id,
        content: isFlagged ? `${content}\n${FLAGGED_NOTE}` : content,
      },
    ],
    summaries: [...summaries, { toolId: name, status: outcome.status }],
  };
  if (isFailedStatus(outcome.status)) {
    const failed = { toolId: name, status: outcome.status };
    return { state: reviseAfterFailure(next, failed), stop: undefined };
  }
  return { state: next, stop: undefined };
}

async function stepModel(ports: AgentPorts, input: AgentRunInput): Promise<Step> {
  const { state, limits, priority } = input;
  const { iteration, messages, dataClass } = state;
  if (iteration >= limits.maxIterations) {
    return { state, stop: { status: "limit_reached", limit: "iterations" } };
  }
  // Out of revisions, the tools are withdrawn so the model can only report (ADR-090).
  const isReportOnly = isOutOfRevisions(state, limits);
  const request: ModelRequest = {
    tier: "standard",
    dataClass,
    messages,
    tools: isReportOnly ? [] : offeredTools(input),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  };
  const outcome = await ports.generate(request, priority);
  const { status } = outcome;
  if (status === "quota_exhausted") {
    const { resetAt } = outcome;
    return { state, stop: { status: "awaiting_quota", resetAt } };
  }
  if (status !== "ok") {
    return { state, stop: { status: "failed", reason: status } };
  }
  const { text, toolCalls } = outcome.result;
  if (toolCalls.length === 0) {
    const done = {
      ...state,
      iteration: iteration + 1,
      messages: [...messages, { role: "assistant" as const, content: text }],
    };
    return { state: done, stop: { status: "completed", text } };
  }
  if (isReportOnly) {
    return { state, stop: { status: "limit_reached", limit: "plan_revisions" } };
  }
  return {
    state: { ...state, iteration: iteration + 1, pending: [...toolCalls] },
    stop: undefined,
  };
}

export function createAgentLoop(ports: AgentPorts) {
  const { checkpoint, isCancelRequested, nowMs } = ports;

  async function nextStep(input: AgentRunInput): Promise<Step> {
    const { state } = input;
    const { runId, pending } = state;
    if (await isCancelRequested(runId)) {
      return { state, stop: { status: "cancelled" } };
    }
    return pending.length > 0 ? await stepTool(ports, input) : await stepModel(ports, input);
  }

  async function run(input: AgentRunInput): Promise<{ outcome: AgentOutcome; state: RunState }> {
    const { limits } = input;
    const sliceStart = nowMs();
    const baseElapsed = input.state.elapsedMs;
    let current = input;
    for (;;) {
      const { state, stop } = await nextStep(current);
      const stamped = { ...state, elapsedMs: baseElapsed + (nowMs() - sliceStart) };
      await checkpoint(stamped);
      if (stop !== undefined) {
        return { outcome: stop, state: stamped };
      }
      if (stamped.elapsedMs > limits.wallTimeMs) {
        return { outcome: { status: "handoff" }, state: stamped };
      }
      current = { ...current, state: stamped };
    }
  }

  return { run };
}
