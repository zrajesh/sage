import { describe, expect, it } from "vitest";
import { createMemoryLedger } from "@/server/platform/llm/quota-ledger";
import { createModelRouter } from "@/server/platform/llm/router";
import { createSimulatedModel } from "@/server/platform/llm/simulated-model";
import { createAgentLoop } from "./loop";
import { call, route, setup } from "./loop-fixture";
import { CHAT_LIMITS, newRunState } from "./types";

describe("agent loop limits", () => {
  it("stops when cancellation is requested", async () => {
    const { run } = setup([call("c1", "notes.read", { q: "a" }), { kind: "text", text: "x" }], {
      cancelAfter: 1,
    });
    expect((await run()).outcome).toEqual({ status: "cancelled" });
  });

  it("stops at the iteration limit", async () => {
    const script = Array.from({ length: 5 }, (_, index) =>
      call(`c${index}`, "notes.read", { q: String(index) }),
    );
    const { run } = setup(script, { limits: { ...CHAT_LIMITS, maxIterations: 2 } });
    expect((await run()).outcome).toEqual({ status: "limit_reached", limit: "iterations" });
  });

  it("stops at the tool-call limit", async () => {
    const script = Array.from({ length: 5 }, (_, index) =>
      call(`c${index}`, "notes.read", { q: String(index) }),
    );
    const { run } = setup(script, { limits: { ...CHAT_LIMITS, maxToolCalls: 2 } });
    expect((await run()).outcome).toEqual({ status: "limit_reached", limit: "tool_calls" });
  });

  it("blocks an identical call repeated past the limit", async () => {
    const script = [1, 2, 3, 4].map((index) => call(`c${index}`, "notes.read", { q: "same" }));
    const { run } = setup([...script, { kind: "text", text: "give up" }]);
    const { state } = await run();
    expect(state.summaries.map(({ status }) => status)).toEqual([
      "ok",
      "ok",
      "repeated_call_blocked",
      "repeated_call_blocked",
    ]);
  });

  it("waits for quota instead of failing when every route is exhausted", async () => {
    const providers = new Map([["sim", createSimulatedModel({ id: "sim" })]]);
    const router = createModelRouter({
      routes: [{ ...route, limits: { requestsPerDay: 0, tokensPerDay: 0 } }],
      providers,
      ledger: createMemoryLedger(),
    });
    const loop = createAgentLoop({
      generate: (request, priority) => router.generate(request, priority),
      executeTool: () => Promise.reject(new Error("unused")),
      checkpoint: () => Promise.resolve(),
      isCancelRequested: () => Promise.resolve(false),
      nowMs: () => 0,
    });
    const state = newRunState({ runId: "r", userId: "u", messages: [] });
    const { outcome } = await loop.run({
      state,
      tools: [],
      limits: CHAT_LIMITS,
      priority: "interactive",
    });
    expect(outcome.status).toBe("awaiting_quota");
  });
});

describe("agent loop offered tools", () => {
  it("refuses a call to a tool that was not offered, without running it", async () => {
    const script = [call("c1", "web.fetch", { url: "https://example.com" })];
    const { run } = setup([...script, { kind: "text", text: "done" }], {
      tools: [{ name: "notes.read", description: "read", parameters: {} }],
    });
    const { outcome, state } = await run();
    const { summaries, toolCallCount, isTainted, messages } = state;
    expect(outcome).toEqual({ status: "completed", text: "done" });
    expect(summaries).toEqual([{ toolId: "web.fetch", status: "tool_not_offered" }]);
    expect(toolCallCount).toBe(0);
    expect(isTainted).toBe(false);
    const refusal = messages.find(({ role }) => role === "tool");
    expect(JSON.parse(refusal?.content ?? "{}")).toEqual({
      error: "tool_not_offered",
      revise: expect.stringContaining("Revise the plan") as unknown,
    });
  });

  it("refuses every call when no tools are offered", async () => {
    const { run } = setup([call("c1", "notes.read", { q: "a" }), { kind: "text", text: "ok" }], {
      tools: [],
    });
    const { state } = await run();
    expect(state.summaries).toEqual([{ toolId: "notes.read", status: "tool_not_offered" }]);
  });
});
