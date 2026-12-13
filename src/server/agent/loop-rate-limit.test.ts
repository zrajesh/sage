import { describe, expect, it } from "vitest";
import type { ToolOutcome } from "@/server/modules/tools/service";
import type { RouteOutcome } from "@/server/platform/llm/router";
import type { ToolCall, ToolDefinition } from "@/server/platform/llm/types";
import { createAgentLoop, MAX_RATE_LIMIT_WAITS } from "./loop";
import { BACKGROUND_LIMITS, newRunState, type RunState } from "./types";

const NOW = Date.UTC(2026, 11, 13, 12, 0, 0);
const USAGE = { inputTokens: 1, outputTokens: 1 };
const LIST_CALL: ToolCall = { id: "c1", name: "github.list_issues", arguments: { repo: "a/b" } };
const TOOLS: ToolDefinition[] = [
  { name: "github.list_issues", description: "list", parameters: { type: "object" } },
];

function reply(toolCalls: ToolCall[], text = ""): RouteOutcome {
  const finishReason = toolCalls.length > 0 ? "tool_calls" : "stop";
  return { status: "ok", routeKey: "sim", result: { text, toolCalls, usage: USAGE, finishReason } };
}

/** A loop whose GitHub tool is rate limited for the first `limited` calls. */
function setup(limited: number) {
  const replies = [reply([LIST_CALL]), reply([], "Two issues are open.")];
  const toolRuns: string[] = [];
  let modelCalls = 0;
  const loop = createAgentLoop({
    generate: () => {
      const next = replies[Math.min(modelCalls, replies.length - 1)] ?? reply([], "done");
      modelCalls += 1;
      return Promise.resolve(next);
    },
    executeTool: ({ idempotencyKey }) => {
      toolRuns.push(idempotencyKey);
      const outcome: ToolOutcome =
        toolRuns.length <= limited
          ? { status: "rate_limited", retryAfterSeconds: 900 }
          : { status: "ok", output: { issues: 2 }, trust: "trusted" };
      return Promise.resolve(outcome);
    },
    checkpoint: () => Promise.resolve(),
    isCancelRequested: () => Promise.resolve(false),
    nowMs: () => NOW,
  });
  const state = newRunState({
    runId: "r1",
    userId: "u1",
    messages: [{ role: "user", content: "Which issues are open?" }],
  });
  const run = (from: RunState, priority: "interactive" | "background") =>
    loop.run({ state: from, tools: TOOLS, limits: BACKGROUND_LIMITS, priority });
  return { run, state, toolRuns, modelCalls: () => modelCalls };
}

describe("agent loop and provider rate limits", () => {
  it("parks background work until the limit resets, then runs the same call again", async () => {
    const { run, state, toolRuns } = setup(1);
    const { outcome: waiting, state: parked } = await run(state, "background");
    expect(waiting).toEqual({
      status: "awaiting_quota",
      resetAt: new Date(NOW + 900_000),
      reason: "rate_limited",
    });
    // The call stays at the head: nothing about it is reported to the model yet.
    const { pending, summaries } = parked;
    expect(pending).toEqual([LIST_CALL]);
    expect(summaries).toEqual([]);

    const resumed = await run(parked, "background");
    expect(resumed.outcome).toEqual({ status: "completed", text: "Two issues are open." });
    expect(toolRuns).toHaveLength(2);
    // Same idempotency key, so an outside write that was turned away runs at most once.
    expect(toolRuns[0]).toBe(toolRuns[1]);
  });

  it("stops waiting after a few resets and reports the call as failed", async () => {
    const { run, state, toolRuns } = setup(Infinity);
    let current = state;
    for (let wait = 0; wait < MAX_RATE_LIMIT_WAITS; wait += 1) {
      const { outcome, state: next } = await run(current, "background");
      expect(outcome).toMatchObject({ status: "awaiting_quota", reason: "rate_limited" });
      current = next;
    }
    const { outcome: last, state: ended } = await run(current, "background");
    expect(last.status).toBe("completed");
    expect(toolRuns).toHaveLength(MAX_RATE_LIMIT_WAITS + 1);
    expect(ended.summaries).toEqual([{ toolId: "github.list_issues", status: "rate_limited" }]);
  });

  it("tells the model in an interactive run when the owner can try again", async () => {
    const { run, state, toolRuns } = setup(1);
    const { outcome, state: after } = await run(state, "interactive");
    expect(outcome.status).toBe("completed");
    expect(toolRuns).toHaveLength(1);
    const { messages, revisions } = after;
    const toolMessage = messages.find((message) => message.role === "tool");
    expect(toolMessage?.content).toContain('"error":"rate_limited"');
    expect(toolMessage?.content).toContain("try again in 15 minute(s)");
    expect(revisions).toHaveLength(1);
  });
});
