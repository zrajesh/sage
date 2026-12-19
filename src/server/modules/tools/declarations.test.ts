import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { actionHash } from "@/server/platform/crypto/action-hash";
import { declarationProblem, defineTool, type ToolDefinition } from "./define-tool";
import { createRegistry } from "./registry";
import { createToolExecutor, memoryWriteLedger, type AuditEvent, type ToolCall } from "./service";

type Echo = { text: string };

const base: ToolDefinition<Echo, Echo> = {
  id: "demo.echo",
  version: 1,
  description: "Echoes synthetic text.",
  input: z.object({ text: z.string() }),
  output: z.object({ text: z.string() }),
  permission: "demo:read",
  risk: "read",
  timeoutMs: 100,
  retry: { attempts: 1 },
  idempotency: "not_needed",
  audit: "outcome",
  outputTrust: "trusted",
  hasEgress: false,
  effect: "none",
  execute: (input) => Promise.resolve(input),
};

const call: ToolCall = {
  userId: "u1",
  runId: "r1",
  toolId: "demo.echo",
  rawInput: { text: "hi" },
  idempotencyKey: "k",
  isTainted: false,
  explicitRequest: true,
};

function setup(definition: ToolDefinition<Echo, Echo>) {
  const events: AuditEvent[] = [];
  const executor = createToolExecutor({
    registry: createRegistry([defineTool(definition)]),
    permissions: { modeFor: () => Promise.resolve("allow") },
    sources: { isEnabled: () => Promise.resolve(true) },
    approvals: { consume: () => Promise.resolve(false) },
    audit: (event) => {
      events.push(event);
      return Promise.resolve();
    },
    writes: memoryWriteLedger(),
  });
  return { executor, events };
}

/** A tool body that fails `failures` times, then answers. */
function flaky(failures: number) {
  let calls = 0;
  const execute = (input: Echo) => {
    calls += 1;
    return calls <= failures ? Promise.reject(new Error("synthetic")) : Promise.resolve(input);
  };
  return { execute, calls: () => calls };
}

describe("tool declarations (TOOL-1)", () => {
  it("accepts declarations that agree with the risk and effect", () => {
    expect(declarationProblem(base)).toBeUndefined();
    const send = {
      ...base,
      permission: "mail:act",
      risk: "sensitive",
      effect: "act",
      idempotency: "required",
      audit: "action",
    } as const;
    expect(declarationProblem(send)).toBeUndefined();
  });

  it("refuses a permission whose access does not match what the tool does", () => {
    expect(declarationProblem({ ...base, permission: "demo:write" })).toMatch(/demo|<area>:read/);
    expect(declarationProblem({ ...base, permission: "Bad Area:read" })).toMatch(/<area>:read/);
    expect(() => defineTool({ ...base, risk: "internal_write", idempotency: "required" })).toThrow(
      'Tool demo.echo: permission must be "<area>:write"',
    );
  });

  it("refuses a write without idempotency, a retried outside write and an unaudited action", () => {
    const write = { ...base, permission: "demo:write", risk: "internal_write" } as const;
    expect(declarationProblem(write)).toMatch(/idempotency/);
    const act = {
      ...base,
      permission: "demo:act",
      risk: "external_write",
      effect: "act",
      idempotency: "required",
      audit: "action",
    } as const;
    expect(declarationProblem({ ...act, retry: { attempts: 2 } })).toMatch(/tried once/);
    expect(declarationProblem({ ...act, audit: "outcome" })).toMatch(/audits "action"/);
  });
});

describe("retry policy", () => {
  it("tries a failing read again up to its declared attempts and audits the tries", async () => {
    const body = flaky(1);
    const { executor, events } = setup({ ...base, retry: { attempts: 2 }, execute: body.execute });
    expect(await executor.execute(call)).toEqual({
      status: "ok",
      output: { text: "hi" },
      trust: "trusted",
    });
    expect(body.calls()).toBe(2);
    expect(events[0]).toMatchObject({ outcome: "ok", attempts: 2 });
  });

  it("stops after the declared attempts and reports the failure", async () => {
    const body = flaky(5);
    const { executor } = setup({ ...base, retry: { attempts: 3 }, execute: body.execute });
    expect(await executor.execute(call)).toEqual({ status: "failed", category: "error" });
    expect(body.calls()).toBe(3);
  });

  it("tries once when the policy says so", async () => {
    const body = flaky(1);
    const { executor } = setup({ ...base, execute: body.execute });
    expect(await executor.execute(call)).toEqual({ status: "failed", category: "error" });
    expect(body.calls()).toBe(1);
  });
});

describe("audit setting", () => {
  it("records the permission, and the action hash only for tools that audit the action", async () => {
    const { executor, events } = setup(base);
    await executor.execute(call);
    expect(events[0]).toEqual({
      userId: "u1",
      runId: "r1",
      toolId: "demo.echo",
      outcome: "ok",
      permission: "demo:read",
    });
    const detailed = setup({ ...base, audit: "action" });
    const { executor: detailedExecutor, events: detailedEvents } = detailed;
    await detailedExecutor.execute(call);
    const hash = actionHash({ toolId: "demo.echo", toolVersion: 1, input: { text: "hi" } });
    expect(detailedEvents[0]).toMatchObject({ actionHash: hash.toString("hex") });
  });

  it("never records the input itself", async () => {
    const { executor, events } = setup({ ...base, audit: "action" });
    await executor.execute({ ...call, rawInput: { text: "synthetic-private-words" } });
    expect(JSON.stringify(events)).not.toContain("synthetic-private-words");
  });
});
