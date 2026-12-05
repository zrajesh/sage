/**
 * Tool executor (architecture 01, rule 4: all external effects pass through here).
 * Public: createToolExecutor(ports).execute(call); defineTool and createRegistry are re-exported
 * so other modules reach tools only through this file. Order of checks, none of which trusts the
 * model: known tool, input schema, owner permission, approval rules (permission mode, risk level,
 * tainted egress), single-use approval consumption, timeout, output schema, audit, trust label.
 * Expected outcomes are results, not exceptions. createPostgresExecutor wires the ports to the
 * database (postgres-ports.ts): tool permissions, approvals and the audit log stay in this module.
 */
import { actionHash } from "@/server/platform/crypto/action-hash";
import type { Db } from "@/server/platform/db/tx";
import type { DataClass } from "@/server/platform/llm/types";
import type { Risk, Tool } from "./define-tool";
import { postgresPorts } from "./postgres-ports";
import type { ToolRegistry } from "./registry";

export { defineTool, type Risk, type Tool } from "./define-tool";
export { createRegistry, type ToolRegistry } from "./registry";
export { defaultMode } from "./postgres-ports";
export { canAllow, setToolMode, toolModes, type PermissionTarget } from "./permissions";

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
};

export type ApprovalReason =
  "permission_ask" | "sensitive" | "external_write" | "tainted_egress" | "acting";

export type RefusalReason = "not_requested" | "source_off";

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
  | { status: "failed"; category: "timeout" | "error" | "invalid_output" };

export type AuditEvent = {
  userId: string;
  runId: string;
  toolId: string;
  outcome: ToolOutcome["status"];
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

async function runWithTimeout(tool: Tool, input: unknown, call: ToolCall): Promise<unknown> {
  const { userId, runId, idempotencyKey } = call;
  const controller = new AbortController();
  const { timeoutMs } = tool;
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  try {
    const context = { userId, runId, idempotencyKey, signal: controller.signal };
    const aborted = new Promise<never>((_resolve, reject) => {
      controller.signal.addEventListener("abort", () => {
        reject(new Error("tool_timeout"));
      });
    });
    return await Promise.race([tool.run(input, context), aborted]);
  } finally {
    clearTimeout(timer);
  }
}

export function createToolExecutor(ports: ExecutorPorts) {
  const { registry, permissions, sources, approvals, audit, onAuditFailure } = ports;

  /**
   * ACT-1, ACT-2 and ACT-4: checked in code before any approval or execution. A run that read
   * untrusted content may change nothing, even inside Sage, that the owner did not ask for.
   */
  async function refusal(tool: Tool, call: ToolCall): Promise<RefusalReason | undefined> {
    const { effect, source, risk } = tool;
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
    return undefined;
  }

  async function decide(call: ToolCall): Promise<ToolOutcome> {
    const { userId, runId, toolId, rawInput, isTainted } = call;
    const tool = registry.get(toolId);
    if (tool === undefined) {
      return { status: "unknown_tool" };
    }
    const parsed = tool.parseInput(rawInput);
    const { input, invalidFields } = parsed;
    if (invalidFields.length > 0) {
      return { status: "invalid_input", fields: invalidFields };
    }
    const mode = await permissions.modeFor(userId, toolId);
    if (mode === "off") {
      return { status: "denied" };
    }
    const refusedFor = await refusal(tool, call);
    if (refusedFor !== undefined) {
      return { status: "refused", reason: refusedFor };
    }
    const reasons = approvalReasons(tool, mode, isTainted);
    if (reasons.length > 0) {
      const { version, risk } = tool;
      const hash = actionHash({ toolId, toolVersion: version, input });
      const isGranted = await approvals.consume({ userId, runId, actionHash: hash });
      if (!isGranted) {
        return {
          status: "needs_approval",
          reasons,
          actionHash: hash,
          risk,
          input: parsed.input,
        };
      }
    }
    return await execute(tool, input, call);
  }

  async function execute(tool: Tool, input: unknown, call: ToolCall): Promise<ToolOutcome> {
    try {
      const raw = await runWithTimeout(tool, input, call);
      try {
        const { outputDataClass, outputTrust } = tool;
        const ok = { status: "ok" as const, output: tool.parseOutput(raw), trust: outputTrust };
        return outputDataClass === undefined ? ok : { ...ok, dataClass: outputDataClass };
      } catch {
        return { status: "failed", category: "invalid_output" };
      }
    } catch (error) {
      const isTimeout = error instanceof Error && error.message === "tool_timeout";
      return { status: "failed", category: isTimeout ? "timeout" : "error" };
    }
  }

  async function executeCall(call: ToolCall): Promise<ToolOutcome> {
    const { userId, runId, toolId } = call;
    const outcome = await decide(call);
    const event = { userId, runId, toolId, outcome: outcome.status };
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
