/**
 * Sandbox tools (ADV-4; ADR-086). `sandbox.run_code` runs JavaScript the agent wrote in a fresh
 * sandbox with no application secrets, no network, a time limit and an output limit, and returns
 * what it printed. The input has no network option: the agent cannot open the network itself;
 * allowed hosts come only from the owner's list (browser actions, ADV-3). The output is untrusted,
 * since the code may print text it was given from outside. It changes nothing in Sage or outside,
 * but counts as egress, so a tainted run needs the owner's approval to run code.
 * Public: createSandboxTools(sandbox), SANDBOX_RUN_CODE_TOOL_ID.
 */
import { z } from "zod";
import { defineTool, type Tool } from "@/server/modules/tools/service";
import { SANDBOX_LANGUAGES, SANDBOX_LIMITS, type Sandbox } from "@/server/platform/sandbox/types";

export const SANDBOX_RUN_CODE_TOOL_ID = "sandbox.run_code";

const { maxCodeBytes, defaultTimeoutMs, maxTimeoutMs } = SANDBOX_LIMITS;
/** The executor's own limit: the sandbox's longest run plus time to start and clean up. */
const TOOL_TIMEOUT_MS = maxTimeoutMs + 10_000;

const inputSchema = z.strictObject({
  language: z.enum(SANDBOX_LANGUAGES),
  code: z
    .string()
    .min(1)
    .refine((code) => Buffer.byteLength(code, "utf8") <= maxCodeBytes, {
      error: `Code is limited to ${maxCodeBytes} bytes.`,
    }),
  timeoutSeconds: z
    .number()
    .int()
    .min(1)
    .max(maxTimeoutMs / 1000)
    .optional(),
});

const outputSchema = z.object({
  status: z.enum(["ok", "error", "timeout", "output_limit", "memory_limit", "cancelled"]),
  exitCode: z.number().int().nullable(),
  stdout: z.string(),
  stderr: z.string(),
  isTruncated: z.boolean(),
  durationMs: z.number().int(),
});

export function createSandboxTools(sandbox: Sandbox): Tool[] {
  return [
    defineTool({
      id: SANDBOX_RUN_CODE_TOOL_ID,
      version: 1,
      description:
        "Run JavaScript (Node.js) in an isolated sandbox and get what it printed. Use it to " +
        "calculate, transform data or check code. The sandbox has no network, no secrets and an " +
        `empty folder; runs stop after ${defaultTimeoutMs / 1000} seconds unless timeoutSeconds ` +
        "says otherwise. Print results with console.log.",
      input: inputSchema,
      output: outputSchema,
      risk: "read",
      permission: "sandbox:read",
      retry: { attempts: 1 },
      idempotency: "not_needed",
      audit: "action",
      timeoutMs: TOOL_TIMEOUT_MS,
      outputTrust: "untrusted",
      // The sandbox's network rule is its own, not Sage's; a tainted run asks before running code,
      // so a missed path in that rule cannot carry what the run read without the owner's yes.
      hasEgress: true,
      effect: "none",
      execute: async (input, { signal }) => {
        const { language, code, timeoutSeconds } = input;
        const timeoutMs = timeoutSeconds === undefined ? defaultTimeoutMs : timeoutSeconds * 1000;
        return await sandbox.runCode({ language, code, allowedHosts: [], timeoutMs, signal });
      },
    }),
  ];
}
