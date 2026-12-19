import { describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";
import { actionHash } from "@/server/platform/crypto/action-hash";
import { accessFor, defineTool, type Effect, type Risk } from "./define-tool";
import { createRegistry } from "./registry";
import {
  createToolExecutor,
  memoryWriteLedger,
  type AuditEvent,
  type WriteLedger,
  type PermissionMode,
  type ToolCall,
} from "./service";

function tool(overrides: {
  id?: string;
  risk?: Risk;
  hasEgress?: boolean;
  trust?: "trusted" | "untrusted";
  effect?: Effect;
  source?: string;
  timeoutMs?: number;
  run?: () => Promise<unknown>;
}) {
  const {
    id = "demo.echo",
    risk = "read",
    hasEgress = false,
    trust = "trusted",
    timeoutMs = 200,
    run,
    effect = "none",
    source,
  } = overrides;
  return defineTool({
    id,
    version: 1,
    description: "demo",
    input: z.object({ text: z.string() }),
    output: z.object({ echoed: z.string() }),
    risk,
    permission: `demo:${accessFor({ risk, effect })}`,
    retry: { attempts: 1 },
    idempotency: risk === "read" ? "not_needed" : "required",
    audit: "action",
    timeoutMs,
    outputTrust: trust,
    hasEgress,
    effect,
    source,
    execute:
      run === undefined
        ? ({ text }) => Promise.resolve({ echoed: text })
        : () => run().then(() => ({ echoed: "x" })),
  });
}

const call: ToolCall = {
  userId: "u1",
  runId: "r1",
  toolId: "demo.echo",
  rawInput: { text: "hi" },
  idempotencyKey: "k",
  isTainted: false,
  explicitRequest: false,
};

function setup(
  tools: ReturnType<typeof tool>[],
  options: {
    mode?: PermissionMode;
    granted?: boolean;
    sourcesOn?: boolean;
    writes?: WriteLedger;
  } = {},
) {
  const { mode = "allow", granted = false, sourcesOn = true } = options;
  const { writes = memoryWriteLedger() } = options;
  const events: AuditEvent[] = [];
  const consume = vi.fn(() => Promise.resolve(granted));
  const executor = createToolExecutor({
    registry: createRegistry(tools),
    permissions: { modeFor: () => Promise.resolve(mode) },
    sources: { isEnabled: () => Promise.resolve(sourcesOn) },
    approvals: { consume },
    audit: (event) => {
      events.push(event);
      return Promise.resolve();
    },
    writes,
  });
  return { executor, events, consume };
}

describe("tool executor", () => {
  it("runs a permitted read tool and labels the result trusted", async () => {
    const { executor } = setup([tool({})]);
    expect(await executor.execute(call)).toEqual({
      status: "ok",
      output: { echoed: "hi" },
      trust: "trusted",
    });
  });

  it("rejects unknown tools and invalid input without running anything", async () => {
    const { executor } = setup([tool({})]);
    expect(await executor.execute({ ...call, toolId: "nope" })).toEqual({ status: "unknown_tool" });
    expect(await executor.execute({ ...call, rawInput: { text: 5 } })).toEqual({
      status: "invalid_input",
      fields: ["text"],
    });
  });

  it("denies a tool the owner has switched off", async () => {
    const { executor } = setup([tool({})], { mode: "off" });
    expect(await executor.execute(call)).toEqual({ status: "denied" });
  });

  it("always asks for approval on sensitive tools, even when allowed", async () => {
    const { executor } = setup([tool({ risk: "sensitive" })], { mode: "allow" });
    expect(await executor.execute(call)).toMatchObject({
      status: "needs_approval",
      reasons: ["sensitive"],
    });
  });
});

describe("tool executor approval rules", () => {
  it("asks for approval on external writes unless the owner relaxed that tool", async () => {
    const relaxed = setup([tool({ risk: "external_write" })], { mode: "allow" });
    expect((await relaxed.executor.execute(call)).status).toBe("ok");
    const strict = setup([tool({ risk: "external_write" })], { mode: "ask" });
    expect(await strict.executor.execute(call)).toMatchObject({
      status: "needs_approval",
      reasons: ["external_write", "permission_ask"],
    });
  });

  it("requires approval for egress tools in a tainted run even when allowed", async () => {
    const { executor } = setup([tool({ hasEgress: true })], { mode: "allow" });
    expect(await executor.execute({ ...call, isTainted: true })).toMatchObject({
      status: "needs_approval",
      reasons: ["tainted_egress"],
    });
    expect((await executor.execute({ ...call, isTainted: false })).status).toBe("ok");
  });

  it("binds the approval request to the exact action", async () => {
    const { executor, consume } = setup([tool({ risk: "sensitive" })]);
    const outcome = await executor.execute(call);
    const expected = actionHash({ toolId: "demo.echo", toolVersion: 1, input: { text: "hi" } });
    expect(outcome).toMatchObject({ actionHash: expected });
    expect(consume).toHaveBeenCalledWith({ userId: "u1", runId: "r1", actionHash: expected });
  });

  it("executes once the approval is consumed", async () => {
    const { executor } = setup([tool({ risk: "sensitive" })], { granted: true });
    expect((await executor.execute(call)).status).toBe("ok");
  });

  it("does not consume approvals for calls that need none", async () => {
    const { executor, consume } = setup([tool({})]);
    await executor.execute(call);
    expect(consume).not.toHaveBeenCalled();
  });

  it("reports untrusted output so the run can become tainted", async () => {
    const { executor } = setup([tool({ trust: "untrusted" })]);
    expect(await executor.execute(call)).toMatchObject({ status: "ok", trust: "untrusted" });
  });

  it("fails with a timeout category when the tool is too slow", async () => {
    const slow = tool({
      timeoutMs: 20,
      run: () => new Promise((resolve) => setTimeout(resolve, 500)),
    });
    const { executor } = setup([slow]);
    expect(await executor.execute(call)).toEqual({ status: "failed", category: "timeout" });
  });

  it("fails with an error category when the tool throws, without leaking the message", async () => {
    const broken = tool({ run: () => Promise.reject(new Error("db password leaked")) });
    const { executor } = setup([broken]);
    const outcome = await executor.execute(call);
    expect(outcome).toEqual({ status: "failed", category: "error" });
  });
});

describe("tool output", () => {
  it("rejects output that does not match the declared schema", async () => {
    const bad = defineTool({
      id: "demo.echo",
      version: 1,
      description: "d",
      input: z.object({ text: z.string() }),
      output: z.object({ echoed: z.string().check(z.minLength(10)) }),
      risk: "read",
      permission: "demo:read",
      retry: { attempts: 1 },
      idempotency: "not_needed",
      audit: "outcome",
      timeoutMs: 100,
      outputTrust: "trusted",
      hasEgress: false,
      effect: "none",
      execute: () => Promise.resolve({ echoed: "short" }),
    });
    const { executor } = setup([bad]);
    expect(await executor.execute(call)).toEqual({ status: "failed", category: "invalid_output" });
  });

  it("audits every outcome", async () => {
    const { executor, events } = setup([tool({ risk: "sensitive" })]);
    await executor.execute(call);
    await executor.execute({ ...call, toolId: "nope" });
    expect(events.map(({ outcome }) => outcome)).toEqual(["needs_approval", "unknown_tool"]);
  });

  it("refuses to register the same tool twice", () => {
    expect(() => createRegistry([tool({}), tool({})])).toThrow(/twice/);
  });
});

describe("audit failures", () => {
  it("still returns the result when the audit write fails, and reports the failure", async () => {
    const reported: AuditEvent[] = [];
    const executor = createToolExecutor({
      registry: createRegistry([tool({})]),
      permissions: { modeFor: () => Promise.resolve("allow") },
      sources: { isEnabled: () => Promise.resolve(true) },
      approvals: { consume: () => Promise.resolve(false) },
      audit: () => Promise.reject(new Error("db down")),
      writes: memoryWriteLedger(),
      onAuditFailure: (event) => {
        reported.push(event);
      },
    });
    expect(await executor.execute(call)).toMatchObject({ status: "ok" });
    expect(reported).toHaveLength(1);
  });
});

describe("acting rule (ACT-1 to ACT-5)", () => {
  const asked = { ...call, explicitRequest: true };

  it("refuses a send or a draft the owner did not ask for, before creating any approval", async () => {
    for (const effect of ["act", "draft"] as const) {
      const { executor, consume } = setup([tool({ effect, risk: "sensitive" })], { granted: true });
      expect(await executor.execute(call)).toEqual({ status: "refused", reason: "not_requested" });
      expect(consume).not.toHaveBeenCalled();
    }
  });

  it("refuses unrequested actions in a tainted run too", async () => {
    const { executor } = setup([tool({ effect: "act", risk: "external_write" })]);
    expect(await executor.execute({ ...call, isTainted: true })).toEqual({
      status: "refused",
      reason: "not_requested",
    });
  });

  it("refuses a write inside Sage in a tainted run unless the owner asked for it", async () => {
    const { executor } = setup([tool({ risk: "internal_write" })]);
    expect(await executor.execute({ ...call, isTainted: true })).toEqual({
      status: "refused",
      reason: "not_requested",
    });
    expect((await executor.execute({ ...asked, isTainted: true })).status).toBe("ok");
    expect((await executor.execute(call)).status).toBe("ok");
    const reader = setup([tool({ risk: "read" })]);
    expect((await reader.executor.execute({ ...call, isTainted: true })).status).toBe("ok");
  });

  it("lets a requested draft run without approval", async () => {
    const { executor } = setup([tool({ effect: "draft", risk: "internal_write" })]);
    expect((await executor.execute(asked)).status).toBe("ok");
  });

  it("always asks approval for a requested action, even when the owner allowed the tool", async () => {
    const { executor } = setup([tool({ effect: "act", risk: "external_write" })], {
      mode: "allow",
    });
    expect(await executor.execute(asked)).toMatchObject({
      status: "needs_approval",
      reasons: ["acting"],
    });
  });

  it("executes a requested action only once its approval is consumed", async () => {
    const { executor } = setup([tool({ effect: "act", risk: "external_write" })], {
      granted: true,
    });
    expect((await executor.execute(asked)).status).toBe("ok");
  });

  it("refuses a read from a source the owner has not switched on", async () => {
    const { executor } = setup([tool({ source: "gmail" })], { sourcesOn: false });
    expect(await executor.execute(call)).toEqual({ status: "refused", reason: "source_off" });
    const on = setup([tool({ source: "gmail" })]);
    expect((await on.executor.execute(call)).status).toBe("ok");
  });
});
