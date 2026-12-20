import { describe, expect, it } from "vitest";
import type { SimulatedStep } from "@/server/platform/llm/simulated-model";
import { ACT_TOOLS, call, setup } from "./loop-fixture";
import { FLAGGED_NOTE } from "./screening";
import { BACKGROUND_LIMITS, CHAT_LIMITS } from "./types";

describe("agent loop", () => {
  it("completes with a plain answer", async () => {
    const { run } = setup([{ kind: "text", text: "Hello" }]);
    const { outcome } = await run();
    expect(outcome).toEqual({ status: "completed", text: "Hello" });
  });

  it("runs a tool, feeds the result back and then answers", async () => {
    const { run } = setup([
      call("c1", "notes.read", { q: "plan" }),
      { kind: "text", text: "Done" },
    ]);
    const { outcome, state } = await run();
    expect(outcome.status).toBe("completed");
    const { messages, summaries } = state;
    expect(
      messages.some(({ role, content }) => role === "tool" && content.includes("note about plan")),
    ).toBe(true);
    expect(summaries).toEqual([{ toolId: "notes.read", status: "ok" }]);
  });

  it("checkpoints after every step so a run can resume", async () => {
    const { run, checkpoints } = setup([
      call("c1", "notes.read", { q: "a" }),
      { kind: "text", text: "Done" },
    ]);
    await run();
    expect(checkpoints).toHaveLength(3);
  });

  it("wraps untrusted results as data and taints the run", async () => {
    const { run } = setup([
      call("c1", "web.fetch", { url: "https://x.test" }),
      { kind: "text", text: "Summary" },
    ]);
    const { state } = await run();
    const { isTainted, messages } = state;
    expect(isTainted).toBe(true);
    expect(messages.some(({ content }) => content.startsWith("<untrusted_data>"))).toBe(true);
    const wrapped = messages.find(({ content }) => content.startsWith("<untrusted_data>"));
    expect(wrapped?.content.split("</untrusted_data>")).toHaveLength(2);
  });

  it("raises the run's data class to sensitive after reading mail, and never lowers it", async () => {
    const { run } = setup([
      call("c1", "notes.read", { q: "a" }),
      call("c2", "mail.read", { id: "m1" }),
      call("c3", "notes.read", { q: "b" }),
      { kind: "text", text: "Done" },
    ]);
    const { outcome, state } = await run();
    expect(outcome.status).toBe("completed");
    expect(state.dataClass).toBe("sensitive");
  });

  it("keeps the run's data class when tools return ordinary data", async () => {
    const { run } = setup([call("c1", "notes.read", { q: "a" }), { kind: "text", text: "Done" }]);
    const { state } = await run();
    expect(state.dataClass).toBe("personal");
  });

  it("pauses for approval when a tainted run reaches an egress tool, and resumes once approved", async () => {
    const script: SimulatedStep[] = [
      call("c1", "web.fetch", { url: "https://a.test" }),
      call("c2", "web.fetch", { url: "https://b.test" }),
      { kind: "text", text: "ok" },
    ];
    const paused = setup(script, { ownerUrls: ["https://b.test/"] });
    const { outcome: firstOutcome, state: firstState } = await paused.run();
    expect(firstOutcome).toEqual({ status: "awaiting_approval", toolId: "web.fetch" });
    expect(firstState.pending).toHaveLength(1);
    const resumed = setup([{ kind: "text", text: "ok" }], { approveAll: true });
    const second = await resumed.run(firstState);
    expect(second.outcome).toEqual({ status: "completed", text: "ok" });
  });

  it("reports a failed tool from facts, not from the model's claim", async () => {
    const { run } = setup([
      call("c1", "tasks.create", {}),
      { kind: "text", text: "Task created!" },
    ]);
    const { state } = await run();
    expect(state.summaries).toEqual([{ toolId: "tasks.create", status: "failed" }]);
  });
});

describe("agent loop page addresses", () => {
  it("refuses a page address the owner did not write once the run is tainted (ADR-171)", async () => {
    const { run } = setup(
      [
        call("c1", "web.fetch", { url: "https://a.test" }),
        call("c2", "web.fetch", { url: "https://a.test/?q=private" }),
        { kind: "text", text: "done" },
      ],
      { approveAll: true, ownerUrls: ["https://a.test/"] },
    );
    const { state } = await run();
    const { summaries, messages } = state;
    expect(summaries).toEqual([
      { toolId: "web.fetch", status: "ok" },
      { toolId: "web.fetch", status: "refused" },
    ]);
    expect(messages.at(-2)?.content).toContain("only addresses the owner wrote");
  });
});

describe("agent loop owner requests", () => {
  const script: SimulatedStep[] = [call("c1", "form.send", {}), { kind: "text", text: "Sent!" }];

  it("refuses an outside action the owner's message did not ask for", async () => {
    const { run } = setup(script, { tools: ACT_TOOLS, approveAll: true });
    const { state } = await run();
    expect(state.summaries).toEqual([{ toolId: "form.send", status: "refused" }]);
  });

  it("asks for approval of an action the owner's message asked for, and runs it once approved", async () => {
    const asked = setup(script, { tools: ACT_TOOLS, requestedTools: ["form.send"] });
    const { outcome, state } = await asked.run();
    expect(outcome).toEqual({ status: "awaiting_approval", toolId: "form.send" });
    const resumed = setup([{ kind: "text", text: "Sent!" }], {
      tools: ACT_TOOLS,
      approveAll: true,
    });
    const { state: done } = await resumed.run(state);
    expect(done.summaries).toEqual([{ toolId: "form.send", status: "ok" }]);
  });

  it("counts a request for one tool for that tool only", async () => {
    const { run } = setup(script, {
      tools: ACT_TOOLS,
      approveAll: true,
      requestedTools: ["mail.send"],
    });
    const { state } = await run();
    expect(state.summaries).toEqual([{ toolId: "form.send", status: "refused" }]);
  });
});

describe("agent loop handoff", () => {
  it("hands off to a durable run when the chat time budget is spent", async () => {
    let now = 0;
    const clock = () => {
      now += 50_000;
      return now;
    };
    const script = Array.from({ length: 6 }, (_, index) =>
      call(`c${index}`, "notes.read", { q: String(index) }),
    );
    const { run } = setup(script, { clock });
    const { outcome, state } = await run();
    expect(outcome).toEqual({ status: "handoff" });
    const { wallTimeMs } = CHAT_LIMITS;
    expect(state.elapsedMs).toBeGreaterThan(wallTimeMs);
  });

  it("gives background runs more room than chat", () => {
    const { maxIterations: chat } = CHAT_LIMITS;
    const { maxIterations: background } = BACKGROUND_LIMITS;
    expect(background).toBeGreaterThan(chat);
  });
});

describe("untrusted reads", () => {
  it("remembers each tool that returned untrusted content once, for the approval card", async () => {
    const { run } = setup([
      call("c1", "notes.read", { q: "a" }),
      call("c2", "web.fetch", { url: "https://a.test" }),
      call("c3", "mail.read", { id: "m1" }),
      { kind: "text", text: "Done" },
    ]);
    const { state } = await run();
    expect(state.untrustedReads).toEqual(["web.fetch", "mail.read"]);
  });

  it("screens untrusted results: a flagged page is noted for the model and the approval card", async () => {
    const { run } = setup(
      [
        call("c1", "web.fetch", { url: "https://a.test" }),
        call("c2", "mail.read", { id: "m1" }),
        call("c3", "notes.read", { q: "a" }),
        { kind: "text", text: "Done" },
      ],
      { isScreening: true },
    );
    const { outcome, state } = await run();
    expect(outcome.status).toBe("completed");
    const { untrustedReads, flaggedReads, messages } = state;
    expect(untrustedReads).toEqual(["web.fetch", "mail.read"]);
    expect(flaggedReads).toEqual(["web.fetch"]);
    const tool = messages.filter(({ role }) => role === "tool").map(({ content }) => content);
    expect(tool[0]?.endsWith(`</untrusted_data>\n${FLAGGED_NOTE}`)).toBe(true);
    expect(tool.slice(1).some((content) => content.includes(FLAGGED_NOTE))).toBe(false);
  });

  it("screens nothing when the run has no screening port", async () => {
    const { run } = setup([
      call("c1", "web.fetch", { url: "https://a.test" }),
      { kind: "text", text: "Done" },
    ]);
    const { state } = await run();
    const { flaggedReads, messages } = state;
    expect(flaggedReads).toEqual([]);
    expect(messages.some(({ content }) => content.includes(FLAGGED_NOTE))).toBe(false);
  });
});
