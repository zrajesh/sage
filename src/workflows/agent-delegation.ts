/**
 * The delegate tool of background agent runs (ADV-2; architecture 04 section 5; ADR-085).
 * Responsibility: turn a run's `agent.delegate` call into a sub-run when `decideDelegation` allows
 * it, make the run wait for the sub-run, and, once the sub-run has ended, hand its checked summary
 * back as untrusted data. The call's idempotency key names the sub-run, so a resumed run finds the
 * same sub-run instead of starting another. The sub-run's iterations and tool calls are added to the
 * run's own counters when its report comes back (ADR-132). The owner's mode for the tool is checked
 * before a sub-run starts (TOOL-3; ADR-135): off refuses, ask every time needs an approval bound to
 * the call's input. Public: DELEGATE_TOOL, delegate, delegationMode,
 * isDelegationOffered.
 */
import * as z from "zod/mini";
import type { SubRunEnded, SubRunStarted } from "@/server/agent/loop";
import { decideDelegation } from "@/server/agent/profiles";
import { MAX_RUN_DEPTH, type AgentLimits } from "@/server/agent/types";
import { consumeApproval } from "@/server/modules/approvals/service";
import { DELEGATE_CATALOG_TOOL, DELEGATE_TOOL_ID } from "@/server/modules/sandbox/tool-catalog";
import { toolModes, type PermissionMode, type ToolOutcome } from "@/server/modules/tools/service";
import {
  findSubRun,
  hasSubRun,
  loadBackgroundRun,
  startSubRun,
  subRunReport,
} from "@/server/modules/usage/service";
import { actionHash } from "@/server/platform/crypto/action-hash";
import type { Db, Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import type { ToolDefinition } from "@/server/platform/llm/types";

const TASK_MAX_CHARS = 2000;
/** Part of the action hash, so an approval given for one version never covers another. */
const DELEGATE_TOOL_VERSION = 1;
const DETAIL_MAX_CHARS = 300;

const inputSchema = z.object({
  profile: z.enum(["research", "engineering", "planning"]),
  task: z.string().check(z.trim(), z.minLength(1), z.maxLength(TASK_MAX_CHARS)),
  reason: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("isolation"),
      detail: z.string().check(z.maxLength(DETAIL_MAX_CHARS)),
    }),
    z.object({ kind: z.literal("measured_benefit"), estimatedTokens: z.int().check(z.gte(0)) }),
  ]),
});

export const DELEGATE_TOOL: ToolDefinition = {
  name: DELEGATE_TOOL_ID,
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

/** The owner's mode for the delegate tool (allow when never changed, as for any read tool). */
export async function delegationMode(tx: Tx): Promise<PermissionMode> {
  const modes = await toolModes(tx, [DELEGATE_CATALOG_TOOL]);
  return modes.get(DELEGATE_TOOL_ID) ?? "ask";
}

/**
 * Off refuses; ask every time consumes a matching approval or asks for one (the run then waits).
 * Undefined means the sub-run may start.
 */
async function permissionOutcome(
  tx: Tx,
  call: { runId: string; input: unknown },
): Promise<ToolOutcome | undefined> {
  const { runId, input } = call;
  const mode = await delegationMode(tx);
  if (mode === "off") {
    return { status: "refused", reason: "tool_off" };
  }
  if (mode === "allow") {
    return undefined;
  }
  const hash = actionHash({ toolId: DELEGATE_TOOL_ID, toolVersion: DELEGATE_TOOL_VERSION, input });
  if (await consumeApproval(tx, { runId, actionHash: hash, now: new Date() })) {
    return undefined;
  }
  const { risk } = DELEGATE_CATALOG_TOOL;
  return { status: "needs_approval", reasons: ["permission_ask"], actionHash: hash, risk, input };
}

function invalidFields(error: z.core.$ZodError): string[] {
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
  const refused = await permissionOutcome(tx, { runId, input: data });
  if (refused !== undefined) {
    return refused;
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

/**
 * Only a run the owner started may delegate (depth limit 1); its profile may still leave it out, and
 * so may the owner (ADR-135). A run that already delegated keeps the tool so its waiting call still
 * finds it after the owner switches it off.
 */
export async function isDelegationOffered(
  db: Db,
  run: { userId: string; runId: string; depth: number },
): Promise<boolean> {
  const { userId, runId, depth } = run;
  if (depth >= MAX_RUN_DEPTH) {
    return false;
  }
  return await withOwner(
    db,
    userId,
    async (tx) => (await delegationMode(tx)) !== "off" || (await hasSubRun(tx, runId)),
  );
}
