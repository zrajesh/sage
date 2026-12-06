/**
 * Tool definition (architecture 02, section 7). Registering a definition is the only step needed
 * to add a tool. Public: defineTool(definition), types Tool, ToolContext, Risk.
 */
import { z, ZodError } from "zod";
import type { DataClass } from "@/server/platform/llm/types";

export const RISKS = ["read", "internal_write", "external_write", "sensitive"] as const;
export type Risk = (typeof RISKS)[number];

export const EFFECTS = ["none", "draft", "act"] as const;
export type Effect = (typeof EFFECTS)[number];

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
  input: z.ZodType<Input>;
  output: z.ZodType<Output>;
  risk: Risk;
  timeoutMs: number;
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
  execute: (input: Input, context: ToolContext) => Promise<Output>;
};

/** A registered tool with its input and output types erased, for storage in the registry. */
export type Tool = {
  id: string;
  version: number;
  description: string;
  risk: Risk;
  timeoutMs: number;
  outputTrust: "trusted" | "untrusted";
  hasEgress: boolean;
  effect: Effect;
  source: string | undefined;
  outputDataClass: DataClass | undefined;
  /** invalidFields is empty exactly when the input is valid. */
  parseInput: (raw: unknown) => { input: unknown; invalidFields: string[] };
  run: (input: unknown, context: ToolContext) => Promise<unknown>;
  parseOutput: (raw: unknown) => unknown;
  /** The input as JSON Schema, for offering the tool to a model. */
  parameters: () => Record<string, unknown>;
};

const jsonObjectSchema = z.record(z.string(), z.unknown());

export function defineTool<Input, Output>(definition: ToolDefinition<Input, Output>): Tool {
  const { id, version, description, risk, timeoutMs, outputTrust, hasEgress } = definition;
  const { effect, source, outputDataClass } = definition;
  const { input: inputSchema, output: outputSchema, execute } = definition;
  return {
    id,
    version,
    description,
    risk,
    timeoutMs,
    outputTrust,
    hasEgress,
    effect,
    source,
    outputDataClass,
    parseInput: (raw) => {
      try {
        return { input: inputSchema.parse(raw), invalidFields: [] };
      } catch (error) {
        if (error instanceof ZodError) {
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
