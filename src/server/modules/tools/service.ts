/**
 * Tool executor (architecture 01, rule 4: all external effects pass through here).
 * Public: createToolExecutor(ports).execute(call). Order of checks, none of which trusts the
 * model: known tool, input schema, owner permission, approval rules (permission mode, risk level,
 * tainted egress), single-use approval consumption, timeout, output schema, audit, trust label.
 * Expected outcomes are results, not exceptions.
 */
import { actionHash } from "@/server/platform/crypto/action-hash";
import type { Risk, Tool } from "./define-tool";
import type { ToolRegistry } from "./registry";

export type PermissionMode = "off" | "ask" | "allow";

export type ToolCall = {
  userId: string;
  runId: string;
  toolId: string;
  rawInput: unknown;
  idempotencyKey: string;
  /** True once the run has read untrusted content. */
  isTainted: boolean;
};

export type ApprovalReason = "permission_ask" | "sensitive" | "external_write" | "tainted_egress";

export type ToolOutcome =
  | { status: "ok"; output: unknown; trust: "trusted" | "untrusted" }
  | { status: "unknown_tool" }
  | { status: "invalid_input"; fields: string[] }
  | { status: "denied" }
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
  /** Atomically consumes a matching approved request; true only once per approval. */
  approvals: {
    consume(grant: { userId: string; runId: string; actionHash: Buffer }): Promise<boolean>;
  };
  audit: (event: AuditEvent) => Promise<void>;
};

export function approvalReasons(
  tool: Tool,
  mode: PermissionMode,
  isTainted: boolean,
): ApprovalReason[] {
  const { risk, hasEgress } = tool;
  const reasons: ApprovalReason[] = [];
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
  const { registry, permissions, approvals, audit } = ports;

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
        return { status: "ok", output: tool.parseOutput(raw), trust: tool.outputTrust };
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
    await audit({ userId, runId, toolId, outcome: outcome.status });
    return outcome;
  }

  return { execute: executeCall };
}
