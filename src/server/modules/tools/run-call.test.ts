import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { defineTool } from "./define-tool";
import { execute, retryDelayMs } from "./run-call";
import type { ToolCall } from "./service";

const call: ToolCall = {
  userId: "u1",
  runId: "r1",
  toolId: "demo.flaky",
  rawInput: { text: "hi" },
  idempotencyKey: "k",
  isTainted: false,
  explicitRequest: false,
};

function flakyTool(run: (signal: AbortSignal) => Promise<unknown>, timeoutMs = 200) {
  return defineTool({
    id: "demo.flaky",
    version: 1,
    description: "demo",
    input: z.object({ text: z.string() }),
    output: z.object({ echoed: z.string() }),
    risk: "read",
    permission: "demo:read",
    retry: { attempts: 3 },
    idempotency: "not_needed",
    audit: "action",
    timeoutMs,
    outputTrust: "trusted",
    hasEgress: false,
    effect: "none",
    execute: (_input, { signal }) => run(signal).then(() => ({ echoed: "x" })),
  });
}

describe("tool retries (B8)", () => {
  it("grows the backoff ceiling per retry, capped, with jitter below it", () => {
    const top = () => 0.999_999;
    expect([1, 2, 3, 4, 5, 6].map((retry) => retryDelayMs(retry, top))).toEqual([
      199, 399, 799, 1599, 1999, 1999,
    ]);
    expect(retryDelayMs(3, () => 0)).toBe(0);
  });

  it("waits between attempts, never before the first", async () => {
    let calls = 0;
    const waits: number[] = [];
    const tool = flakyTool(() => {
      calls += 1;
      return calls < 3 ? Promise.reject(new Error("flaky")) : Promise.resolve();
    });
    const result = await execute(tool, {
      input: { text: "hi" },
      call,
      wait: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    });
    expect(result).toMatchObject({ attempts: 3, outcome: { status: "ok" } });
    expect(waits).toHaveLength(2);
    expect(waits[0]).toBeLessThan(200);
    expect(waits[1]).toBeLessThan(400);
  });

  it("aborts the signal of a call that timed out", async () => {
    const signals: AbortSignal[] = [];
    const tool = flakyTool((signal) => {
      signals.push(signal);
      return new Promise(() => undefined);
    }, 20);
    const result = await execute(tool, {
      input: { text: "hi" },
      call,
      wait: () => Promise.resolve(),
    });
    expect(result).toMatchObject({
      attempts: 3,
      outcome: { status: "failed", category: "timeout" },
    });
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, true, true]);
  });
});
