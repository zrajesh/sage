/**
 * Tool definition (architecture 02, section 7). Registering a definition is the only step needed
 * to add a tool. Each tool declares its permission, retry policy, idempotency and audit setting
 * (TOOL-1, ADR-120); contradicting declarations are refused when the tool is defined.
 * Public: defineTool(definition), accessFor, declarationProblem, types Tool, ToolContext, Risk.
 */
import * as z from "zod/mini";
import type { DataClass } from "@/server/platform/llm/types";

export const RISKS = ["read", "internal_write", "external_write", "sensitive"] as const;
export type Risk = (typeof RISKS)[number];

export const EFFECTS = ["none", "draft", "act"] as const;
export type Effect = (typeof EFFECTS)[number];

/** The access a tool's permission scope grants: reading, changing Sage, or acting outside it. */
export const ACCESSES = ["read", "write", "act"] as const;
export type Access = (typeof ACCESSES)[number];

/** The permission a tool needs, as `area:access` (for example "tasks:write", "mail:act"). */
export type Permission = `${string}:${Access}`;

/**
 * How often the executor may try a call that failed or timed out (attempts in total, at most 3).
 * Outside writes never repeat (ADR-063), so they declare 1.
 */
export type RetryPolicy = { attempts: 1 | 2 | 3 };

/** "required" when the tool changes anything: it must honour the call's idempotency key. */
export type Idempotency = "required" | "not_needed";

/**
 * What the audit row of each call records besides the tool, run, permission and outcome:
 * "action" adds the action hash, which ties the row to the exact input and its approval without
 * storing the input itself. Every call is audited either way (TOOL-6).
 */
export type AuditSetting = "outcome" | "action";

export type ToolContext = {
  userId: string;
  runId: string;
  idempotencyKey: string;
  signal: AbortSignal;
};

export type ToolDefinition<Input, Output> = {
  id: string;
  version: number;
  description: string;
  input: z.ZodMiniType<Input>;
  output: z.ZodMiniType<Output>;
  /** The permission the tool needs (TOOL-1); its access must agree with the risk and effect. */
  permission: Permission;
  risk: Risk;
  timeoutMs: number;
  retry: RetryPolicy;
  idempotency: Idempotency;
  audit: AuditSetting;
  /** Results of untrusted tools (web pages, mail) taint the run that reads them. */
  outputTrust: "trusted" | "untrusted";
  /** True when the tool can send data out of the system. */
  hasEgress: boolean;
  /**
   * What the tool does for the owner (ACT rules): "none" reads or changes only Sage, "draft" prepares
   * text for a reply or message, "act" sends, posts, buys, books, submits or changes something
   * outside Sage. Required, so no tool can be registered without saying which.
   */
  effect: Effect;
  /** The connected source a read tool uses; the owner must have switched it on (ACT-4). */
  source?: string | undefined;
  /**
   * The data class of what the tool returns when it is above the run's (mail bodies are
   * "sensitive", architecture 04 section 1); every later model call of the run is routed by it.
   */
  outputDataClass?: DataClass | undefined;
  /**
   * The input field holding a web address the tool opens. In a tainted run it must be an address
   * the owner wrote, verbatim; any other is refused (architecture 06 section 4 rule 2, ADR-171).
   */
  ownerUrlField?: string | undefined;
  execute: (input: Input, context: ToolContext) => Promise<Output>;
};

/** A registered tool with its input and output types erased, for storage in the registry. */
export type Tool = {
  id: string;
  version: number;
  description: string;
  permission: Permission;
  risk: Risk;
  timeoutMs: number;
  retry: RetryPolicy;
  idempotency: Idempotency;
  audit: AuditSetting;
  outputTrust: "trusted" | "untrusted";
  hasEgress: boolean;
  effect: Effect;
  source: string | undefined;
  outputDataClass: DataClass | undefined;
  ownerUrlField: string | undefined;
  /** invalidFields is empty exactly when the input is valid. */
  parseInput: (raw: unknown) => { input: unknown; invalidFields: string[] };
  run: (input: unknown, context: ToolContext) => Promise<unknown>;
  parseOutput: (raw: unknown) => unknown;
  /** The input as JSON Schema, for offering the tool to a model. */
  parameters: () => Record<string, unknown>;
};

const jsonObjectSchema = z.record(z.string(), z.unknown());

type Declarations = Pick<
  ToolDefinition<unknown, unknown>,
  "permission" | "risk" | "effect" | "retry" | "idempotency" | "audit"
>;

/** The access a tool's permission must name, from what the tool does. */
export function accessFor({ risk, effect }: Pick<Declarations, "risk" | "effect">): Access {
  if (effect === "act") return "act";
  return risk === "read" ? "read" : "write";
}

/**
 * Why the declarations contradict each other, or undefined when they agree. A tool that changes
 * anything needs idempotency, an outside write is tried once, and a tool that needs approval
 * records its action hash in the audit log.
 */
export function declarationProblem(tool: Declarations): string | undefined {
  const { permission, risk, effect, retry, idempotency, audit } = tool;
  const access = accessFor(tool);
  const area = permission.slice(0, permission.lastIndexOf(":"));
  if (!/^[a-z][a-z0-9_.-]*$/.test(area) || permission !== `${area}:${access}`) {
    return `permission must be "<area>:${access}"`;
  }
  if (risk !== "read" && idempotency !== "required") {
    return "a tool that changes anything needs idempotency";
  }
  if (effect === "act" && retry.attempts !== 1) {
    return "an outside write is tried once";
  }
  const needsActionAudit = effect === "act" || risk === "external_write" || risk === "sensitive";
  if (needsActionAudit && audit !== "action") {
    return 'a tool that needs approval audits "action"';
  }
  return undefined;
}

export function defineTool<Input, Output>(definition: ToolDefinition<Input, Output>): Tool {
  const { id, version, description, risk, timeoutMs, outputTrust, hasEgress } = definition;
  const { effect, source, outputDataClass, permission, retry, idempotency, audit } = definition;
  const { input: inputSchema, output: outputSchema, execute, ownerUrlField } = definition;
  const problem = declarationProblem(definition);
  if (problem !== undefined) {
    throw new Error(`Tool ${id}: ${problem}`);
  }
  return {
    id,
    version,
    description,
    permission,
    risk,
    timeoutMs,
    retry,
    idempotency,
    audit,
    outputTrust,
    hasEgress,
    effect,
    source,
    outputDataClass,
    ownerUrlField,
    parseInput: (raw) => {
      try {
        return { input: inputSchema.parse(raw), invalidFields: [] };
      } catch (error) {
        if (error instanceof z.core.$ZodError) {
          return {
            input: undefined,
            invalidFields: error.issues.map(({ path }) => path.join(".")),
          };
        }
        throw error;
      }
    },
    // The executor only passes values that parseInput produced, so the input type is trusted here.
    run: (input, context) => execute(inputSchema.parse(input), context),
    parseOutput: (raw) => outputSchema.parse(raw),
    parameters: () => jsonObjectSchema.parse(z.toJSONSchema(inputSchema)),
  };
}
