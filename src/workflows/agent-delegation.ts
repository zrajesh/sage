/**
 * The delegate tool of background agent runs (ADV-2; architecture 04 section 5; ADR-085).
 * Responsibility: turn a run's `agent.delegate` call into a sub-run when `decideDelegation` allows
 * it, make the run wait for the sub-run, and, once the sub-run has ended, hand its checked summary
 * back as untrusted data. The call's idempotency key names the sub-run, so a resumed run finds the
 * same sub-run instead of starting another. The sub-run's iterations and tool calls are added to the
 * run's own counters when its report comes back (ADR-132). Public: DELEGATE_TOOL, delegate.
 */
import { z } from "zod";
import type { SubRunEnded, SubRunStarted } from "@/server/agent/loop";
import { decideDelegation } from "@/server/agent/profiles";
import type { AgentLimits } from "@/server/agent/types";
import type { ToolOutcome } from "@/server/modules/tools/service";
import {
  findSubRun,
  hasSubRun,
  loadBackgroundRun,
  startSubRun,
  subRunReport,
} from "@/server/modules/usage/service";
import type { Tx } from "@/server/platform/db/tx";
import type { ToolDefinition } from "@/server/platform/llm/types";

const TASK_MAX_CHARS = 2000;
const DETAIL_MAX_CHARS = 300;

const inputSchema = z.object({
  profile: z.enum(["research", "engineering", "planning"]),
  task: z.string().trim().min(1).max(TASK_MAX_CHARS),
  reason: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("isolation"), detail: z.string().max(DETAIL_MAX_CHARS) }),
    z.object({ kind: z.literal("measured_benefit"), estimatedTokens: z.number().int().min(0) }),
  ]),
});

export const DELEGATE_TOOL: ToolDefinition = {
  name: "agent.delegate",
  description:
    "Hand one read-only part of this job to a specialist sub-run (research, engineering or " +
    "planning) and wait for its summary. Only when it keeps a lot of tool output out of this run " +
    "(estimate the tokens) or isolates untrusted or sensitive material (say what). Once per run. " +
    "The sub-run " +
    "cannot act or write; its summary comes back as data.",
  parameters: z.toJSONSchema(inputSchema),
};

type InOwner = <T>(work: (tx: Tx) => Promise<T>) => Promise<T>;

type DelegateCall = { runId: string; rawInput: unknown; idempotencyKey: string };

function invalidFields(error: z.ZodError): string[] {
  return [...new Set(error.issues.map(({ path }) => path.join(".") || "input"))];
}

/** Starts the sub-run when the rule allows it; otherwise says why not, as a trusted result. */
async function startIfAllowed(
  tx: Tx,
  call: DelegateCall,
  limits: AgentLimits,
): Promise<ToolOutcome | SubRunStarted> {
  const { runId, rawInput, idempotencyKey } = call;
  const { success, error, data } = inputSchema.safeParse(rawInput);
  if (!success) {
    return { status: "invalid_input", fields: invalidFields(error) };
  }
  if (await hasSubRun(tx, runId)) {
    // One sub-run per run, so a parent can never spend more than twice what it had left.
    return {
      status: "ok",
      trust: "trusted",
      output: { delegated: false, reason: "already_delegated" },
    };
  }
  const stored = await loadBackgroundRun(tx, runId);
  if (stored === undefined) {
    return { status: "failed", category: "error" };
  }
  const { state: parent } = stored;
  const { profile, task, reason } = data;
  const { depth, profile: parentProfile, iteration, toolCallCount, elapsedMs } = parent;
  const { maxIterations, maxToolCalls, wallTimeMs } = limits;
  const decision = decideDelegation({
    priority: "background",
    ...{ depth, parentProfile, profile, reason },
    remaining: {
      iterations: maxIterations - iteration,
      toolCalls: maxToolCalls - toolCallCount,
      wallTimeMs: wallTimeMs - elapsedMs,
    },
  });
  if (!decision.allowed) {
    const { reason: refusal } = decision;
    return { status: "ok", trust: "trusted", output: { delegated: false, reason: refusal } };
  }
  const { limits: subLimits } = decision;
  const subRunId = await startSubRun(tx, {
    ...{ parent, delegationKey: idempotencyKey, profile, task },
    limits: subLimits,
  });
  return { status: "awaiting_subrun", subRunId };
}

/**
 * Runs a delegate call for the run `call.runId`, whose total limits are `limits`. Waits while the
 * sub-run is going; once it has ended, returns its report as untrusted output at its data class.
 */
export async function delegate(
  inOwner: InOwner,
  call: DelegateCall,
  limits: AgentLimits,
): Promise<ToolOutcome | SubRunStarted | SubRunEnded> {
  const { runId: parentRunId, idempotencyKey: delegationKey } = call;
  return await inOwner(async (tx) => {
    const existing = await findSubRun(tx, { parentRunId, delegationKey });
    if (existing === undefined) {
      return await startIfAllowed(tx, call, limits);
    }
    const report = subRunReport(existing);
    if (report === undefined) {
      const { id: subRunId } = existing;
      return { status: "awaiting_subrun", subRunId };
    }
    const { output, dataClass, spent } = report;
    return {
      status: "ok",
      trust: "untrusted",
      output: { delegated: true, ...output },
      dataClass,
      spent,
    };
  });
}
