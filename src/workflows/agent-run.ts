/**
 * Agent run workflow (WF-1, architecture 07 sections 1 and 4; ADR-052). Responsibility: drive one
 * slice of a background agent run from its last checkpoint. Every step is checkpointed under a fence
 * and renews the work's lease, so a crashed or redeployed worker's run is resumed by the dispatcher
 * from the last finished step; a worker that lost its lease stops without writing. When every model
 * is at its limit the run waits for the reset time without using up an attempt; a run that reaches
 * its slice time is handed to a fresh attempt at once. Input is the run's id only.
 * A run whose last worker stopped without finishing ends with its buried work (`agentRunBuried`).
 * Public: createAgentRunHandler(deps), runAgentWork, agentRunBuried.
 */
import * as z from "zod/mini";
import {
  createAgentLoop,
  type AgentPorts,
  type SubRunEnded,
  type SubRunStarted,
} from "@/server/agent/loop";
import { PROFILES, profileTools } from "@/server/agent/profiles";
import type { AgentLimits, AgentOutcome, RunState } from "@/server/agent/types";
import {
  actionApprovalState,
  APPROVAL_TTL_MS,
  requestApproval,
} from "@/server/modules/approvals/service";
import { planFrom } from "@/server/agent/plan";
import { screenUntrusted } from "@/server/agent/screening";
import { appendBackgroundAnswer } from "@/server/modules/conversations/service";
import { githubDepsFor } from "@/server/modules/github/deps";
import { createGithubReadTools, offeredGithubReads } from "@/server/modules/github/tools";
import { createBrowserTools } from "@/server/modules/sandbox/browser-tools";
import { getAllowedHosts } from "@/server/modules/sandbox/allowed-hosts";
import { offeredSandboxTools } from "@/server/modules/sandbox/tool-catalog";
import { createSandboxTools } from "@/server/modules/sandbox/tools";
import {
  createPostgresExecutor,
  createRegistry,
  type ToolOutcome,
} from "@/server/modules/tools/service";
import {
  beginRunSlice,
  endAbandonedRun,
  endRunSlice,
  failUnfinishedRun,
  isRunCancelRequested,
  loadBackgroundRun,
  recordRunStep,
  saveRunCheckpoint,
  settleRunEnd,
} from "@/server/modules/usage/service";
import {
  PermanentWorkflowError,
  type BuriedHandlers,
  type WorkflowHandler,
  type WorkflowJob,
} from "@/server/modules/workflows/service";
import { getDb } from "@/server/platform/db/client";
import { DELEGATE_TOOL, delegate, isDelegationOffered } from "./agent-delegation";
import type { Db, Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { log } from "@/server/platform/http/logger";
import { getChatModel } from "@/server/platform/llm/chat-model";
import type { ToolDefinition } from "@/server/platform/llm/types";
import { getBrowser, getSandbox } from "@/server/platform/sandbox/get-sandbox";

const inputSchema = z.object({ runId: z.uuid() });

/** After an unanswered request expires, the run continues without the action. */
const APPROVAL_GRACE_MS = 5000;

/** A slice ends well inside the work's lease; the run continues in a fresh attempt (handoff). */
const SLICE_MS = 4 * 60 * 1000;

/** Thrown inside a slice when a newer worker took the run over; nothing more may be written. */
class LeaseLostError extends Error {
  constructor() {
    super("lease_lost");
    this.name = "LeaseLostError";
  }
}

export type AgentRunDeps = {
  db: Db;
  generate: AgentPorts["generate"];
  executeTool: (call: Parameters<AgentPorts["executeTool"]>[0]) => Promise<ToolOutcome>;
  /**
   * The tools that may be offered: the same for every run, or chosen per owner at each slice. The
   * run's capability profile narrows them further.
   */
  tools: ToolDefinition[] | ((tx: Tx) => Promise<ToolDefinition[]>);
  /**
   * Screens each untrusted result on the guard tier, through `generate` (security 4 rule 7,
   * ADR-142). A signal only; on in production.
   */
  isScreening?: boolean;
  /** Overrides the limits of the run's profile (tests). */
  limits?: AgentLimits;
  sliceMs?: number;
  nowMs?: () => number;
};

/** A run waiting for its sub-run is woken when the sub-run ends; this is only the fallback. */
const SUBRUN_RECHECK_MS = 15 * 60 * 1000;

/** `limits` are the run's total limits (a delegate call cuts the sub-run's from what is left). */
type Slice = {
  userId: string;
  runId: string;
  seq: number;
  job: WorkflowJob;
  limits: AgentLimits;
};

type InOwner = <T>(work: Parameters<typeof withOwner<T>>[2]) => Promise<T>;

type CallOutcome = ToolOutcome | SubRunStarted | SubRunEnded;

/**
 * An action that needs the owner's approval pauses the run (ADR-054): the first time, an approval
 * request is recorded and the run waits; while it is pending the run keeps waiting; once it was
 * rejected or ran out of time the action counts as denied, so the run goes on without it and says so.
 */
async function askWhenNeeded(
  inOwner: InOwner,
  call: Parameters<AgentPorts["executeTool"]>[0],
  outcome: CallOutcome,
): Promise<CallOutcome> {
  if (outcome.status !== "needs_approval") {
    return outcome;
  }
  const { userId, runId, toolId, untrustedReads: untrustedSources, flaggedReads } = call;
  const { actionHash, risk, input } = outcome;
  const now = new Date();
  const state = await inOwner((tx) => actionApprovalState(tx, { runId, actionHash, now }));
  if (state === "closed") {
    return { status: "denied" };
  }
  if (state === "none") {
    const request = { userId, runId, toolId, target: toolId, input, actionHash, risk };
    const sources = { untrustedSources, flaggedSources: flaggedReads };
    await inOwner((tx) => requestApproval(tx, { ...request, ...sources }, now));
  }
  return outcome;
}

function slicePorts(deps: AgentRunDeps, slice: Slice): AgentPorts {
  const { db, generate, executeTool, nowMs = Date.now, isScreening = false } = deps;
  const { userId, runId, seq, job, limits } = slice;
  const inOwner: InOwner = (work) => withOwner(db, userId, work);
  const record = async (
    step: Omit<Parameters<typeof recordRunStep>[1], "userId" | "runId" | "seq">,
  ) => {
    if (!(await inOwner((tx) => recordRunStep(tx, { ...step, userId, runId, seq })))) {
      throw new LeaseLostError();
    }
  };
  // Every model call, screening included, is recorded as a step with its route and tokens.
  const recordedGenerate: AgentPorts["generate"] = async (request, priority) => {
    const started = nowMs();
    const outcome = await generate(request, priority);
    if (outcome.status === "ok") {
      const { routeKey, result } = outcome;
      const { inputTokens: input, outputTokens: output } = result.usage;
      const { tier } = request;
      await record({
        kind: "model",
        status: "ok",
        latencyMs: nowMs() - started,
        route: { routeKey, tier },
        tokens: { input, output },
      });
    }
    return outcome;
  };
  const screening: Pick<AgentPorts, "screen"> = isScreening
    ? { screen: (input) => screenUntrusted(recordedGenerate, input) }
    : {};
  return {
    ...screening,
    generate: recordedGenerate,
    executeTool: async (call) => {
      const started = nowMs();
      const outcome = await askWhenNeeded(
        inOwner,
        call,
        call.toolId === DELEGATE_TOOL.name
          ? await delegate(inOwner, call, limits)
          : await executeTool(call),
      );
      if (outcome.status === "awaiting_subrun") {
        // Recorded once the sub-run has ended and the call has its result.
        return outcome;
      }
      const { status } = outcome;
      const { toolId } = call;
      await record({
        kind: "tool",
        status: status === "ok" ? "ok" : "error",
        latencyMs: nowMs() - started,
        content: { toolId, outcome: status },
      });
      return outcome;
    },
    checkpoint: async (state: RunState) => {
      const isSaved = await inOwner((tx) => saveRunCheckpoint(tx, { runId, seq, state }));
      if (!isSaved || !(await job.renewLease())) {
        throw new LeaseLostError();
      }
    },
    isCancelRequested: (id) => inOwner((tx) => isRunCancelRequested(tx, id)),
    nowMs,
  };
}

/**
 * Records how the slice ended. A completed run handed off from a chat saves its answer there in the
 * same transaction, so the answer appears exactly when the run shows Completed.
 */
async function endSlice(
  db: Db,
  ref: { userId: string; runId: string; seq: number; conversationId: string | null },
  outcome: AgentOutcome,
): Promise<boolean> {
  const { userId, runId, seq, conversationId } = ref;
  // A background answer never shows a plan block as text, even one the model wrote unasked.
  const content = "text" in outcome ? planFrom(outcome.text).text : undefined;
  return await withOwner(db, userId, async (tx) => {
    const isApplied = await endRunSlice(tx, { runId, seq, outcome });
    if (isApplied && content !== undefined && conversationId !== null) {
      await appendBackgroundAnswer(tx, { userId, conversationId, content, runId });
    }
    if (isApplied) {
      // An ended sub-run wakes its parent; an ended parent stops its sub-runs.
      await settleRunEnd(tx, runId);
    }
    return isApplied;
  });
}

async function runSlice(deps: AgentRunDeps, job: WorkflowJob, runId: string): Promise<void> {
  const { db, tools, sliceMs = SLICE_MS } = deps;
  const { userId } = job;
  const stored = await withOwner(db, userId, (tx) => loadBackgroundRun(tx, runId));
  if (stored === undefined) {
    throw new PermanentWorkflowError("run_not_found");
  }
  const seq = await withOwner(db, userId, (tx) => beginRunSlice(tx, runId));
  if (seq === undefined) {
    // Ended while it waited (cancelled, or finished by an earlier attempt): nothing to do.
    return;
  }
  const { state, conversationId } = stored;
  const { elapsedMs, profile, depth, limits: cutLimits } = state;
  // A sub-run keeps the limits cut from what its parent had left (ADR-085).
  const limits = deps.limits ?? cutLimits ?? PROFILES[profile].limits;
  const available = typeof tools === "function" ? await withOwner(db, userId, tools) : tools;
  const mayDelegate = await isDelegationOffered(db, { userId, runId, depth });
  const delegation = mayDelegate ? [DELEGATE_TOOL] : [];
  // First, so the cap on offered tools never drops it while a delegate call waits.
  const offered = profileTools(profile, [...delegation, ...available]);
  const sliceLimits = { ...limits, wallTimeMs: Math.min(limits.wallTimeMs, elapsedMs + sliceMs) };
  const loop = createAgentLoop(slicePorts(deps, { userId, runId, seq, job, limits }));
  const { outcome } = await loop.run({
    state,
    tools: offered,
    limits: sliceLimits,
    priority: "background",
  });
  const isHandoffAtTotal =
    outcome.status === "handoff" && sliceLimits.wallTimeMs >= limits.wallTimeMs;
  const final = isHandoffAtTotal
    ? { status: "limit_reached" as const, limit: "wall_time" as const }
    : outcome;
  const isEnded = await endSlice(db, { userId, runId, seq, conversationId }, final);
  if (!isEnded) {
    throw new LeaseLostError();
  }
  const { status } = final;
  if (status === "awaiting_quota") {
    job.resumeAt(final.resetAt);
  } else if (status === "awaiting_approval") {
    // Woken by the owner's decision; otherwise looked at again once the request has expired.
    job.resumeAt(new Date(Date.now() + APPROVAL_TTL_MS + APPROVAL_GRACE_MS));
  } else if (status === "handoff") {
    job.resumeAt(new Date());
  } else if (status === "awaiting_subrun") {
    job.resumeAt(new Date(Date.now() + SUBRUN_RECHECK_MS));
  }
  log("info", "agent_run.slice_ended", { runId, status });
}

/** Builds the handler with its model and tool ports (tests pass simulated ones). */
export function createAgentRunHandler(deps: AgentRunDeps): WorkflowHandler {
  return async (job) => {
    const { input } = job;
    const { success, data } = inputSchema.safeParse(input);
    if (!success) {
      throw new PermanentWorkflowError("invalid_input");
    }
    try {
      await runSlice(deps, job, data.runId);
    } catch (error: unknown) {
      if (error instanceof LeaseLostError) {
        // A newer attempt owns the run; its result stands and this one ends quietly.
        log("warn", "agent_run.lease_lost", { runId: data.runId });
        return;
      }
      const { isLastAttempt = false, userId } = job;
      if (isLastAttempt && !(error instanceof PermanentWorkflowError)) {
        // No attempt follows: the run must not stay "running" (and its chat waiting) for ever.
        const { runId } = data;
        await withOwner(deps.db, userId, async (tx) => {
          await failUnfinishedRun(tx, runId, "retries_exhausted");
          await settleRunEnd(tx, runId);
        });
      }
      throw error;
    }
  };
}

let shared: WorkflowHandler | undefined;

/**
 * The production handler. A background run (a chat handed off) may read the owner's chosen GitHub
 * repositories (ADR-062, ADR-071): the six reads, offered only while GitHub is usable, with a
 * refused credential marking the connection for reconnecting. Their output is untrusted and raises
 * the run to sensitive. It may also run code in a sandbox when this environment has one (ADR-086),
 * and open pages and submit forms on the sites the owner allowed (ADR-087).
 * No writes are offered; the research agent (task 6.1) has its own workflow.
 */
export const runAgentWork: WorkflowHandler = async (job) => {
  if (shared === undefined) {
    const db = getDb();
    const model = getChatModel();
    const githubReads = createGithubReadTools(githubDepsFor);
    const sandbox = getSandbox();
    const sandboxTools = sandbox === undefined ? [] : createSandboxTools(sandbox);
    const browser = getBrowser();
    const allowedHostsFor = (userId: string) => withOwner(db, userId, getAllowedHosts);
    const browserTools =
      browser === undefined ? [] : createBrowserTools({ browser, allowedHostsFor });
    const registry = createRegistry([...githubReads, ...sandboxTools, ...browserTools]);
    const executor = createPostgresExecutor({ db, registry });
    shared = createAgentRunHandler({
      db,
      generate: (request, priority) => model.generate(request, priority),
      isScreening: true,
      executeTool: (call) => executor.execute(call),
      tools: async (tx) => [
        ...(await offeredGithubReads(tx, githubReads)),
        // Not switched off by the owner; browser actions only once a site is allowed.
        ...(await offeredSandboxTools(tx, [...sandboxTools, ...browserTools])),
      ],
    });
  }
  await shared(job);
};

/**
 * Ends the run of buried agent work: its last worker stopped without finishing, so no attempt
 * follows. Cancelled when the owner asked for that, otherwise failed.
 */
export const agentRunBuried: NonNullable<BuriedHandlers["agent_run"]> = async (tx, job) => {
  const { success, data } = inputSchema.safeParse(job.input);
  if (success) {
    const { runId } = data;
    await endAbandonedRun(tx, runId);
    await settleRunEnd(tx, runId);
  }
};
