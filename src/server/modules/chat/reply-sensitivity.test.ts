import { describe, expect, it } from "vitest";
import type { RouteOutcome } from "@/server/platform/llm/router";
import { replyEvents, type ReplyPorts } from "./reply";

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

/** A reply whose search finds nothing; `isSensitive` says whether the chat read a sensitive document before. */
async function dataClassFor(isSensitive: boolean | undefined): Promise<string[]> {
  const classes: string[] = [];
  const ports: ReplyPorts = {
    model: {
      generate: ({ dataClass }) => {
        classes.push(dataClass);
        return Promise.resolve(ok);
      },
    },
    prepare: () =>
      Promise.resolve({
        id: "u1",
        history: [{ role: "user", content: "Something unrelated." }],
        memory: "",
        sources: [],
        projects: [],
        ...(isSensitive === undefined ? {} : { isSensitive }),
      }),
    tools: () => ({ definitions: [], run: () => Promise.reject(new Error("no tools")) }),
    saveReply: () => Promise.resolve("a1"),
    recordRun: () => Promise.resolve(),
    isStopped: () => false,
    pause: () => Promise.resolve(),
  };
  const events: unknown[] = [];
  for await (const event of replyEvents("Something unrelated.", ports)) {
    events.push(event);
  }
  return classes;
}

describe("chat reply data class from the history", () => {
  it("stays sensitive on later turns once the chat has read a sensitive document", async () => {
    expect(await dataClassFor(true)).toEqual(["sensitive"]);
    expect(await dataClassFor(false)).toEqual(["personal"]);
    expect(await dataClassFor(undefined)).toEqual(["personal"]);
  });
});
