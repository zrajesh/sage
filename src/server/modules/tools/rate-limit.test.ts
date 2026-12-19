import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { RateLimitError } from "@/server/platform/errors";
import { ApiError } from "@/server/platform/http/api-error";
import { defineTool, type ToolDefinition } from "./define-tool";
import { createRegistry } from "./registry";
import { createToolExecutor, memoryWriteLedger, type AuditEvent, type ToolCall } from "./service";

type Echo = { text: string };

const read: ToolDefinition<Echo, Echo> = {
  id: "demo.read",
  version: 1,
  description: "Reads synthetic text.",
  input: z.object({ text: z.string() }),
  output: z.object({ text: z.string() }),
  permission: "demo:read",
  risk: "read",
  timeoutMs: 100,
  retry: { attempts: 3 },
  idempotency: "not_needed",
  audit: "outcome",
  outputTrust: "trusted",
  hasEgress: false,
  effect: "none",
  execute: (input) => Promise.resolve(input),
};

const act: ToolDefinition<Echo, Echo> = {
  ...read,
  id: "demo.send",
  permission: "demo:act",
  risk: "external_write",
  retry: { attempts: 1 },
  idempotency: "required",
  audit: "action",
  effect: "act",
};

const call = (toolId: string): ToolCall => ({
  userId: "u1",
  runId: "r1",
  toolId,
  rawInput: { text: "hi" },
  idempotencyKey: "k",
  isTainted: false,
  explicitRequest: true,
});

/** A tool body that is rate limited `limited` times, then answers; counts its calls. */
function limitedBody(limited: number, failure: () => Error) {
  let calls = 0;
  return {
    execute: (input: Echo) => {
      calls += 1;
      return calls <= limited ? Promise.reject(failure()) : Promise.resolve(input);
    },
    calls: () => calls,
  };
}

function setup(definition: ToolDefinition<Echo, Echo>) {
  const events: AuditEvent[] = [];
  const writes = memoryWriteLedger();
  const executor = createToolExecutor({
    registry: createRegistry([defineTool(definition)]),
    permissions: { modeFor: () => Promise.resolve("allow") },
    sources: { isEnabled: () => Promise.resolve(true) },
    approvals: { consume: () => Promise.resolve(true) },
    audit: (event) => {
      events.push(event);
      return Promise.resolve();
    },
    writes,
  });
  return { executor, events };
}

describe("provider rate limits in the tool executor", () => {
  it("returns the time to wait instead of trying a rate-limited read again at once", async () => {
    const body = limitedBody(1, () => new RateLimitError("synthetic", 900));
    const { executor, events } = setup({ ...read, execute: body.execute });
    expect(await executor.execute(call("demo.read"))).toEqual({
      status: "rate_limited",
      retryAfterSeconds: 900,
    });
    expect(body.calls()).toBe(1);
    expect(events[0]).toMatchObject({ outcome: "rate_limited" });
  });

  it("reads the wait from the 429 an integration turned the limit into", async () => {
    const failure = () =>
      new ApiError({ status: 429, code: "rate_limited", message: "x", retryAfterSeconds: 120 });
    const body = limitedBody(1, failure);
    const { executor } = setup({ ...read, execute: body.execute });
    expect(await executor.execute(call("demo.read"))).toEqual({
      status: "rate_limited",
      retryAfterSeconds: 120,
    });
  });

  it("keeps other failures as failures, tried again by the retry policy", async () => {
    const body = limitedBody(5, () => new Error("synthetic"));
    const { executor } = setup({ ...read, execute: body.execute });
    expect(await executor.execute(call("demo.read"))).toEqual({
      status: "failed",
      category: "error",
    });
    expect(body.calls()).toBe(3);
  });

  it("lets a rate-limited outside write run once the limit resets, with the same key", async () => {
    const body = limitedBody(1, () => new RateLimitError("synthetic", 60));
    const { executor } = setup({ ...act, execute: body.execute });
    expect(await executor.execute(call("demo.send"))).toEqual({
      status: "rate_limited",
      retryAfterSeconds: 60,
    });
    // Nothing happened, so the key is free again: the same call now runs, exactly once.
    expect(await executor.execute(call("demo.send"))).toMatchObject({ status: "ok" });
    expect(await executor.execute(call("demo.send"))).toMatchObject({ status: "ok" });
    expect(body.calls()).toBe(2);
  });
});
