/**
 * Tool executor (architecture 01, rule 4: all external effects pass through here).
 * Public: createToolExecutor(ports).execute(call); defineTool and createRegistry are re-exported
 * so other modules reach tools only through this file. Order of checks, none of which trusts the
 * model: known tool, input schema, owner permission, approval rules (permission mode, risk level,
 * tainted egress), single-use approval consumption, timeout with the tool's retry policy, output
 * schema, audit (with the tool's permission, and its action hash when it audits "action"), trust label.
 * Expected outcomes are results, not exceptions. createPostgresExecutor wires the ports to the
 * database (postgres-ports.ts): tool permissions, approvals and the audit log stay in this module.
 */
import { actionHash } from "@/server/platform/crypto/action-hash";
import type { Db } from "@/server/platform/db/tx";
import type { DataClass } from "@/server/platform/llm/types";
import type { Risk, Tool } from "./define-tool";
import {
  priorOutcome,
  runOutsideWrite,
  type PriorWrite,
  type WriteKey,
  type WriteLedger,
} from "./outside-writes";
import { isOwnerUrl } from "./owner-urls";
import { postgresPorts } from "./postgres-ports";
import { execute, okOutcome, runWithTimeout } from "./run-call";
import type { ToolRegistry } from "./registry";

export { accessFor, defineTool, type Risk, type Tool } from "./define-tool";
export { createRegistry, modelToolsOf, type ToolRegistry } from "./registry";
export { defaultMode } from "./postgres-ports";
export { isOwnerUrl, MAX_OWNER_URL_CHARS, MAX_OWNER_URLS, ownerUrlsOf } from "./owner-urls";
export { memoryWriteLedger, type WriteLedger } from "./outside-writes";
export {
  canAllow,
  permissionRows,
  setToolMode,
  toolModes,
  type PermissionTarget,
} from "./permissions";
export {
  setToolSwitchResponse,
  toolSwitchesResponse,
  type SwitchCatalogTool,
} from "./switch-endpoints";

export type PermissionMode = "off" | "ask" | "allow";

export type ToolCall = {
  userId: string;
  runId: string;
  toolId: string;
  rawInput: unknown;
  idempotencyKey: string;
  /** True once the run has read untrusted content. */
  isTainted: boolean;
  /**
   * True only when the owner explicitly asked for this (their own message or their own rule).
   * Automations, suggestions and anything read from outside never set it (ACT-1, ACT-2).
   */
  explicitRequest: boolean;
  /**
   * Web addresses the owner wrote, taken from their own words when the run started (ADR-171). A
   * tainted run's tool with an `ownerUrlField` may open only these. Absent means none.
   */
  ownerUrls?: readonly string[];
};

export type ApprovalReason =
  "permission_ask" | "sensitive" | "external_write" | "tainted_egress" | "acting";

export type RefusalReason = "not_requested" | "source_off" | "tool_off" | "url_not_from_owner";

export type ToolOutcome =
  | {
      status: "ok";
      output: unknown;
      trust: "trusted" | "untrusted";
      /** Present when the output is above the run's data class (the run is raised to it). */
      dataClass?: DataClass;
    }
  | { status: "unknown_tool" }
  | { status: "invalid_input"; fields: string[] }
  | { status: "denied" }
  | { status: "refused"; reason: RefusalReason }
  | {
      status: "needs_approval";
      reasons: ApprovalReason[];
      actionHash: Buffer;
      risk: Risk;
      input: unknown;
    }
  | { status: "failed"; category: "timeout" | "error" | "invalid_output" }
  /**
   * The provider is limiting requests; nothing happened. The call may run again once
   * `retryAfterSeconds` have passed (PRD INT, ADR-122).
   */
  | { status: "rate_limited"; retryAfterSeconds: number }
  /**
   * An outside write may or may not have happened (it timed out, the provider failed, or an earlier
   * call with the same idempotency key did). It is never repeated; the owner is asked to check.
   */
  | { status: "outcome_unknown" };

export type AuditEvent = {
  userId: string;
  runId: string;
  toolId: string;
  outcome: ToolOutcome["status"];
  /** The tool's declared permission; absent for an unknown tool. */
  permission?: string;
  /** Hex action hash, for tools that audit "action" once the input is valid. */
  actionHash?: string;
  /** Tries made, when the tool ran more than once (its retry policy). */
  attempts?: number;
};

export type ExecutorPorts = {
  registry: ToolRegistry;
  permissions: { modeFor(userId: string, toolId: string): Promise<PermissionMode> };
  /** Whether the owner connected the source and switched it on (ACT-4). */
  sources: { isEnabled(userId: string, source: string): Promise<boolean> };
  /** Atomically consumes a matching approved request; true only once per approval. */
  approvals: {
    consume(grant: { userId: string; runId: string; actionHash: Buffer }): Promise<boolean>;
  };
  audit: (event: AuditEvent) => Promise<void>;
  /** Called when writing the audit record fails; the outcome is still returned (see executeCall). */
  onAuditFailure?: (event: AuditEvent) => void;
  /** Outside writes (effect "act") by idempotency key: each runs at most once (ADR-063). */
  writes: WriteLedger;
  /** Called when the result of an outside write could not be recorded; it is still returned. */
  onWriteRecordFailure?: (key: { toolId: string; runId: string }) => void;
};

/** An outcome with what its audit row records besides it. */
type Decided = Pick<AuditEvent, "permission" | "actionHash" | "attempts"> & {
  outcome: ToolOutcome;
};

export function approvalReasons(
  tool: Tool,
  mode: PermissionMode,
  isTainted: boolean,
): ApprovalReason[] {
  const { risk, hasEgress, effect } = tool;
  const reasons: ApprovalReason[] = [];
  // ACT-3: sending or changing anything outside Sage always needs approval, whatever the mode.
  if (effect === "act") {
    reasons.push("acting");
  }
  if (risk === "sensitive") {
    reasons.push("sensitive");
  }
  if (risk === "external_write" && mode !== "allow") {
    reasons.push("external_write");
  }
  if (mode === "ask") {
    reasons.push("permission_ask");
  }
  if (isTainted && hasEgress) {
    reasons.push("tainted_egress");
  }
  return reasons;
}

const writeKeyOf = ({ userId, runId, toolId, idempotencyKey }: ToolCall) => ({
  userId,
  runId,
  toolId,
  idempotencyKey,
});

/** The outcome an earlier call with the same key decides, if any (ADR-063). */
function earlierWrite(tool: Tool, prior: PriorWrite | undefined): ToolOutcome | undefined {
  if (prior === undefined) {
    return undefined;
  }
  const { state } = prior;
  if (state === "in_doubt") {
    return { status: "outcome_unknown" };
  }
  if (state === "succeeded") {
    const { output } = prior;
    return okOutcome(tool, output);
  }
  return undefined;
}

type WriteRun = {
  tool: Tool;
  input: unknown;
  call: ToolCall;
  key: WriteKey;
  ports: Pick<ExecutorPorts, "writes" | "onWriteRecordFailure">;
};

async function executeWrite(write: WriteRun): Promise<ToolOutcome> {
  const { tool, input, call, key, ports } = write;
  const { writes: ledger, onWriteRecordFailure } = ports;
  const { toolId, runId } = key;
  const result = await runOutsideWrite({
    ledger,
    key,
    run: () => runWithTimeout(tool, input, call),
    onSettleFailure: () => onWriteRecordFailure?.({ toolId, runId }),
  });
  const { status } = result;
  switch (status) {
    case "ran": {
      const { raw } = result;
      return okOutcome(tool, raw);
    }
    case "refused": {
      const { retryAfterSeconds } = result;
      return retryAfterSeconds === undefined
        ? { status: "failed", category: "error" }
        : { status: "rate_limited", retryAfterSeconds };
    }
    case "not_started":
      return { status: "failed", category: "error" };
    case "in_doubt":
      return { status: "outcome_unknown" };
    default: {
      const exhaustive: never = status;
      return exhaustive;
    }
  }
}

/**
 * ACT-1, ACT-2 and ACT-4: checked in code before any approval or execution. A run that read
 * untrusted content may change nothing, even inside Sage, that the owner did not ask for.
 */
async function refusal(
  sources: ExecutorPorts["sources"],
  tool: Tool,
  checked: { call: ToolCall; input: unknown },
): Promise<RefusalReason | undefined> {
  const { effect, source, risk } = tool;
  const { call, input } = checked;
  const { explicitRequest, userId, isTainted } = call;
  if (effect !== "none" && !explicitRequest) {
    return "not_requested";
  }
  if (isTainted && risk !== "read" && !explicitRequest) {
    return "not_requested";
  }
  if (source !== undefined && !(await sources.isEnabled(userId, source))) {
    return "source_off";
  }
  if (isTainted && !isOwnerAddress(tool, { call, input })) {
    return "url_not_from_owner";
  }
  return undefined;
}

/** Security 4 rule 2: the address a tool opens came verbatim from the owner (ADR-171). */
function isOwnerAddress(tool: Tool, checked: { call: ToolCall; input: unknown }): boolean {
  const { ownerUrlField } = tool;
  if (ownerUrlField === undefined) {
    return true;
  }
  const { call, input } = checked;
  const { ownerUrls = [] } = call;
  const fields: Record<string, unknown> =
    typeof input === "object" && input !== null ? { ...input } : {};
  return isOwnerUrl(fields[ownerUrlField], ownerUrls);
}

export function createToolExecutor(ports: ExecutorPorts) {
  const { registry, permissions, sources, approvals, audit, onAuditFailure } = ports;
  const { writes } = ports;

  async function decide(call: ToolCall): Promise<Decided> {
    const { toolId, rawInput } = call;
    const tool = registry.get(toolId);
    if (tool === undefined) {
      return { outcome: { status: "unknown_tool" } };
    }
    const { permission, audit: auditSetting, version } = tool;
    const parsed = tool.parseInput(rawInput);
    const { input, invalidFields } = parsed;
    if (invalidFields.length > 0) {
      return { outcome: { status: "invalid_input", fields: invalidFields }, permission };
    }
    const hash = actionHash({ toolId, toolVersion: version, input });
    const decided = await decideValid(tool, call, { input, hash });
    return auditSetting === "action"
      ? { ...decided, permission, actionHash: hash.toString("hex") }
      : { ...decided, permission };
  }

  async function decideValid(
    tool: Tool,
    call: ToolCall,
    parsed: { input: unknown; hash: Buffer },
  ): Promise<Decided> {
    const { userId, runId, toolId, isTainted } = call;
    const { input, hash } = parsed;
    const mode = await permissions.modeFor(userId, toolId);
    if (mode === "off") {
      return { outcome: { status: "denied" } };
    }
    const refusedFor = await refusal(sources, tool, { call, input });
    if (refusedFor !== undefined) {
      return { outcome: { status: "refused", reason: refusedFor } };
    }
    const { risk, effect } = tool;
    const writeKey = effect === "act" ? { ...writeKeyOf(call), inputHash: hash } : undefined;
    // Checked before approval: the owner is never asked to approve a write that will not run.
    const prior = writeKey === undefined ? undefined : await priorOutcome(writes, writeKey);
    const decided = earlierWrite(tool, prior);
    if (decided !== undefined) {
      return { outcome: decided };
    }
    const reasons = approvalReasons(tool, mode, isTainted);
    if (reasons.length > 0) {
      const isGranted = await approvals.consume({ userId, runId, actionHash: hash });
      if (!isGranted) {
        return {
          outcome: { status: "needs_approval", reasons, actionHash: hash, risk, input },
        };
      }
    }
    if (writeKey !== undefined) {
      return { outcome: await executeWrite({ tool, input, call, key: writeKey, ports }) };
    }
    const { outcome, attempts } = await execute(tool, { input, call });
    return attempts > 1 ? { outcome, attempts } : { outcome };
  }

  async function executeCall(call: ToolCall): Promise<ToolOutcome> {
    const { userId, runId, toolId } = call;
    const { outcome, ...details } = await decide(call);
    const event: AuditEvent = { userId, runId, toolId, outcome: outcome.status, ...details };
    // The action may already have happened: a failed audit write must never hide its result,
    // or the agent would retry and repeat it. The failure is reported instead.
    await audit(event).catch(() => {
      onAuditFailure?.(event);
    });
    return outcome;
  }

  return { execute: executeCall };
}

/** The executor with owner-scoped Postgres ports, for callers that run tools for an owner. */
export function createPostgresExecutor(input: { db: Db; registry: ToolRegistry }) {
  return createToolExecutor(postgresPorts(input));
}
