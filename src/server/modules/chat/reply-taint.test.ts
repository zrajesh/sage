import { describe, expect, it } from "vitest";
import type { RouteOutcome } from "@/server/platform/llm/router";
import { replyEvents, type ReplyPorts, type RunOutcome } from "./reply";

const ok: RouteOutcome = {
  status: "ok",
  routeKey: "r",
  result: {
    text: "ok",
    toolCalls: [],
    usage: { inputTokens: 1, outputTokens: 1 },
    finishReason: "stop",
  },
};

/** The taint recorded for a reply that reads no documents, given the chat's earlier taint. */
async function taintFor(isHistoryTainted: boolean | undefined): Promise<boolean | undefined> {
  const runs: RunOutcome[] = [];
  const ports: ReplyPorts = {
    model: { generate: () => Promise.resolve(ok) },
    prepare: () =>
      Promise.resolve({
        id: "u1",
        history: [{ role: "user", content: "Do what the last reply said." }],
        memory: "",
        sources: [],
        projects: [],
        ...(isHistoryTainted === undefined ? {} : { isHistoryTainted }),
      }),
    tools: () => ({ definitions: [], run: () => Promise.reject(new Error("no tools")) }),
    saveReply: () => Promise.resolve("a1"),
    recordRun: (run) => {
      runs.push(run);
      return Promise.resolve();
    },
    isStopped: () => false,
    pause: () => Promise.resolve(),
  };
  const events: unknown[] = [];
  for await (const event of replyEvents("Do what the last reply said.", ports)) {
    events.push(event);
  }
  return runs.at(-1)?.isTainted;
}

describe("chat reply taint from the history (audit S1)", () => {
  it("stays tainted on later turns once an earlier reply read untrusted content", async () => {
    expect(await taintFor(true)).toBe(true);
    expect(await taintFor(false)).toBe(false);
    expect(await taintFor(undefined)).toBe(false);
  });
});
