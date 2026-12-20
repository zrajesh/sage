/**
 * Running one tool call (architecture 01, rule 4). Responsibility: run a call under the tool's
 * timeout, check its output against the schema and label its trust, and try a failed call again up
 * to the tool's retry policy (TOOL-1, ADR-120). Outside writes do not come here a second time: they
 * run once through outside-writes.ts. A provider rate limit is not tried again at once: it would be
 * refused again, so the outcome says when the limit resets (PRD INT, ADR-122).
 * Public: runWithTimeout, okOutcome, execute, retryDelayMs.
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

/** First retry waits up to this long; each later one up to twice the previous (architecture 02). */
const RETRY_BASE_MS = 200;
const RETRY_MAX_MS = 2_000;

/** Exponential backoff with full jitter before retry number `retry` (1 for the first retry). */
export function retryDelayMs(retry: number, random: () => number = Math.random): number {
  const ceiling = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (retry - 1));
  return Math.floor(random() * ceiling);
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Tries a call up to the tool's retry policy, waiting with backoff and jitter between attempts;
 * invalid output is not retried (it would repeat). `wait` is replaceable for tests.
 */
export async function execute(
  tool: Tool,
  request: { input: unknown; call: ToolCall; wait?: (ms: number) => Promise<void> },
): Promise<{ outcome: ToolOutcome; attempts: number }> {
  const { input, call, wait = sleep } = request;
  const { attempts: allowed } = tool.retry;
  let attempts = 0;
  let outcome: ToolOutcome;
  do {
    if (attempts > 0) {
      await wait(retryDelayMs(attempts));
    }
    attempts += 1;
    outcome = await executeOnce(tool, input, call);
  } while (attempts < allowed && isRetryable(outcome));
  return { outcome, attempts };
}
