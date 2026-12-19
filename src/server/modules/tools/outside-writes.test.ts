import { describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";
import { ProviderError } from "@/server/platform/errors";
import { errors } from "@/server/platform/http/api-error";
import { accessFor, defineTool, type Effect } from "./define-tool";
import { memoryWriteLedger, type WriteLedger } from "./outside-writes";
import { createRegistry } from "./registry";
import { createToolExecutor, type ToolCall } from "./service";

/** A synthetic outside write: counts provider calls and answers as `answer` says. */
function sender(answer: () => Promise<void>, effect: Effect = "act") {
  const providerCalls = vi.fn(answer);
  const tool = defineTool({
    id: "demo.send",
    version: 1,
    description: "Sends a synthetic message.",
    input: z.object({ text: z.string() }),
    output: z.object({ sentId: z.string() }),
    risk: "external_write",
    permission: `demo:${accessFor({ risk: "external_write", effect })}`,
    retry: { attempts: 1 },
    idempotency: "required",
    audit: "action",
    timeoutMs: 50,
    outputTrust: "trusted",
    hasEgress: true,
    effect,
    execute: async ({ text }) => {
      await providerCalls();
      return { sentId: `sent-${text}` };
    },
  });
  return { tool, providerCalls };
}

function setup(tool: ReturnType<typeof sender>["tool"], writes: WriteLedger = memoryWriteLedger()) {
  let approvals = 0;
  const onWriteRecordFailure = vi.fn();
  const executor = createToolExecutor({
    registry: createRegistry([tool]),
    permissions: { modeFor: () => Promise.resolve("ask") },
    sources: { isEnabled: () => Promise.resolve(true) },
    approvals: {
      consume: () => {
        const isGranted = approvals > 0;
        approvals = Math.max(0, approvals - 1);
        return Promise.resolve(isGranted);
      },
    },
    audit: () => Promise.resolve(),
    writes,
    onWriteRecordFailure,
  });
  const approveOnce = () => {
    approvals += 1;
  };
  return { executor, approveOnce, onWriteRecordFailure };
}

const call: ToolCall = {
  userId: "u1",
  runId: "r1",
  toolId: "demo.send",
  rawInput: { text: "hi" },
  idempotencyKey: "r1:2:0",
  isTainted: false,
  explicitRequest: true,
};

const never = () => new Promise<void>(() => undefined);

describe("outside writes by idempotency key", () => {
  it("returns the kept result for a repeated key without acting or asking again", async () => {
    const { tool, providerCalls } = sender(() => Promise.resolve());
    const { executor, approveOnce } = setup(tool);
    approveOnce();
    const first = await executor.execute(call);
    const again = await executor.execute(call);
    expect(first).toEqual({ status: "ok", output: { sentId: "sent-hi" }, trust: "trusted" });
    expect(again).toEqual(first);
    expect(providerCalls).toHaveBeenCalledTimes(1);
  });

  it("reports a timed-out write as unknown and never runs that key again", async () => {
    const { tool, providerCalls } = sender(never);
    const { executor, approveOnce } = setup(tool);
    approveOnce();
    expect(await executor.execute(call)).toEqual({ status: "outcome_unknown" });
    approveOnce();
    expect(await executor.execute(call)).toEqual({ status: "outcome_unknown" });
    expect(providerCalls).toHaveBeenCalledTimes(1);
  });

  it("does not ask the owner to approve a write whose outcome is unknown", async () => {
    const { tool } = sender(never);
    const { executor, approveOnce } = setup(tool);
    approveOnce();
    await executor.execute(call);
    expect((await executor.execute(call)).status).toBe("outcome_unknown");
  });

  it("treats a provider outage as unknown: the write may have happened", async () => {
    const { tool, providerCalls } = sender(() => Promise.reject(errors.unavailable()));
    const { executor, approveOnce } = setup(tool);
    approveOnce();
    expect(await executor.execute(call)).toEqual({ status: "outcome_unknown" });
    approveOnce();
    await executor.execute(call);
    expect(providerCalls).toHaveBeenCalledTimes(1);
  });

  it("lets a write the provider refused run again with the same key", async () => {
    let isRefusing = true;
    const { tool, providerCalls } = sender(() =>
      isRefusing
        ? Promise.reject(errors.conflict("stale", "Changed elsewhere."))
        : Promise.resolve(),
    );
    const { executor, approveOnce } = setup(tool);
    approveOnce();
    expect(await executor.execute(call)).toEqual({ status: "failed", category: "error" });
    isRefusing = false;
    approveOnce();
    expect((await executor.execute(call)).status).toBe("ok");
    expect(providerCalls).toHaveBeenCalledTimes(2);
  });

  it("lets a write run again after a provider refusal that changed nothing", async () => {
    const refusal = new ProviderError("not_found", "The tool is no longer approved", false);
    const { tool, providerCalls } = sender(() => Promise.reject(refusal));
    const { executor, approveOnce } = setup(tool);
    approveOnce();
    expect(await executor.execute(call)).toEqual({ status: "failed", category: "error" });
    approveOnce();
    await executor.execute(call);
    expect(providerCalls).toHaveBeenCalledTimes(2);
  });
});

describe("outside writes in doubt", () => {
  it("never runs a key that was used for another input", async () => {
    const { tool, providerCalls } = sender(() => Promise.resolve());
    const { executor, approveOnce } = setup(tool);
    approveOnce();
    await executor.execute(call);
    approveOnce();
    const other = await executor.execute({ ...call, rawInput: { text: "other" } });
    expect(other).toEqual({ status: "outcome_unknown" });
    expect(providerCalls).toHaveBeenCalledTimes(1);
  });

  it("starts no write when the ledger cannot record it", async () => {
    const { tool, providerCalls } = sender(() => Promise.resolve());
    const down = () => Promise.reject(new Error("db down"));
    const claimDown = { ...memoryWriteLedger(), claim: down };
    const findDown = { ...memoryWriteLedger(), find: down };
    const claimSetup = setup(tool, claimDown);
    claimSetup.approveOnce();
    expect(await claimSetup.executor.execute(call)).toEqual({
      status: "failed",
      category: "error",
    });
    const findSetup = setup(tool, findDown);
    findSetup.approveOnce();
    expect(await findSetup.executor.execute(call)).toEqual({ status: "outcome_unknown" });
    expect(providerCalls).not.toHaveBeenCalled();
  });

  it("still returns a write's result when it cannot be recorded, and reports that", async () => {
    const { tool } = sender(() => Promise.resolve());
    const settleDown = { ...memoryWriteLedger(), settle: () => Promise.reject(new Error("down")) };
    const { executor, approveOnce, onWriteRecordFailure } = setup(tool, settleDown);
    approveOnce();
    expect((await executor.execute(call)).status).toBe("ok");
    expect(onWriteRecordFailure).toHaveBeenCalledWith({ toolId: "demo.send", runId: "r1" });
  });

  it("leaves tools that do not act outside Sage out of the ledger", async () => {
    const { tool, providerCalls } = sender(() => Promise.resolve(), "none");
    const writes = memoryWriteLedger();
    const claim = vi.spyOn(writes, "claim");
    const { executor, approveOnce } = setup(tool, writes);
    approveOnce();
    await executor.execute({ ...call, explicitRequest: false });
    approveOnce();
    await executor.execute({ ...call, explicitRequest: false });
    expect(claim).not.toHaveBeenCalled();
    expect(providerCalls).toHaveBeenCalledTimes(2);
  });
});
