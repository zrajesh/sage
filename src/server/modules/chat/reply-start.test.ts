import { describe, expect, it } from "vitest";
import type { RouteOutcome } from "@/server/platform/llm/router";
import { replyEvents, type ReplyPorts, type RunOutcome } from "./reply";

const ok: RouteOutcome = {
  status: "ok",
  routeKey: "r",
  result: {
    text: "A reply long enough to arrive in several pieces.",
    toolCalls: [],
    usage: { inputTokens: 1, outputTokens: 1 },
    finishReason: "stop",
  },
};

/** Runs one reply to its end and returns what it recorded as its run. */
async function recordedRun(outcome: RouteOutcome): Promise<RunOutcome | undefined> {
  const runs: RunOutcome[] = [];
  const ports: ReplyPorts = {
    model: { generate: () => Promise.resolve(outcome) },
    prepare: () =>
      Promise.resolve({
        id: "u1",
        history: [{ role: "user", content: "hi" }],
        memory: "",
        sources: [],
        projects: [],
      }),
    tools: () => ({ definitions: [], run: () => Promise.reject(new Error("no tools")) }),
    saveReply: () => Promise.resolve("a1"),
    recordRun: (run) => {
      runs.push(run);
      return Promise.resolve();
    },
    isStopped: () => false,
    // Each streamed piece takes a little time, so the reply ends after its first words.
    pause: () => new Promise((resolve) => setTimeout(resolve, 2)),
  };
  for await (const event of replyEvents("hi", ports)) {
    expect(event.type).not.toBe("error");
  }
  return runs[0];
}

describe("reply start (monitoring, Median reply start)", () => {
  it("records when the first words went out, before the reply ended", async () => {
    const run = await recordedRun(ok);
    const { replyStartMs = -1, latencyMs = -1 } = run ?? {};
    expect(replyStartMs).toBeGreaterThanOrEqual(0);
    expect(replyStartMs).toBeLessThan(latencyMs);
  });

  it("records no reply start when no model answered", async () => {
    const run = await recordedRun({ status: "quota_exhausted", resetAt: new Date() });
    const { status, replyStartMs } = run ?? {};
    expect(status).toBe("awaiting_quota");
    expect(replyStartMs).toBeUndefined();
  });
});
