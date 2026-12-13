/**
 * Running one tool call (architecture 01, rule 4). Responsibility: run a call under the tool's
 * timeout, check its output against the schema and label its trust, and try a failed call again up
 * to the tool's retry policy (TOOL-1, ADR-120). Outside writes do not come here a second time: they
 * run once through outside-writes.ts. A provider rate limit is not tried again at once: it would be
 * refused again, so the outcome says when the limit resets (PRD INT, ADR-122).
 * Public: runWithTimeout, okOutcome, execute.
 */
import { rateLimitSecondsOf } from "@/server/platform/http/api-error";
import type { Tool } from "./define-tool";
import type { ToolCall, ToolOutcome } from "./service";

export async function runWithTimeout(tool: Tool, input: unknown, call: ToolCall): Promise<unknown> {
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

export function okOutcome(tool: Tool, raw: unknown): ToolOutcome {
  try {
    const { outputDataClass, outputTrust } = tool;
    const ok = { status: "ok" as const, output: tool.parseOutput(raw), trust: outputTrust };
    return outputDataClass === undefined ? ok : { ...ok, dataClass: outputDataClass };
  } catch {
    return { status: "failed", category: "invalid_output" };
  }
}

const isTimeoutError = (error: unknown) =>
  error instanceof Error && error.message === "tool_timeout";

async function executeOnce(tool: Tool, input: unknown, call: ToolCall): Promise<ToolOutcome> {
  try {
    return okOutcome(tool, await runWithTimeout(tool, input, call));
  } catch (error) {
    const retryAfterSeconds = rateLimitSecondsOf(error);
    if (retryAfterSeconds !== undefined) {
      return { status: "rate_limited", retryAfterSeconds };
    }
    return { status: "failed", category: isTimeoutError(error) ? "timeout" : "error" };
  }
}

const isRetryable = (outcome: ToolOutcome) => {
  if (outcome.status !== "failed") return false;
  const { category } = outcome;
  return category !== "invalid_output";
};

/** Tries a call up to the tool's retry policy; invalid output is not retried (it would repeat). */
export async function execute(
  tool: Tool,
  input: unknown,
  call: ToolCall,
): Promise<{ outcome: ToolOutcome; attempts: number }> {
  const { attempts: allowed } = tool.retry;
  let attempts = 0;
  let outcome: ToolOutcome;
  do {
    attempts += 1;
    outcome = await executeOnce(tool, input, call);
  } while (attempts < allowed && isRetryable(outcome));
  return { outcome, attempts };
}
