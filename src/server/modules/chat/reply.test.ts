import { describe, expect, it } from "vitest";
import { ProviderError } from "@/server/platform/errors";
import type { RouteOutcome } from "@/server/platform/llm/router";
import { replyEvents, toEventStream, type ChatEvent, type ReplyPorts } from "./reply";

const ok = (text: string): RouteOutcome => ({
  status: "ok",
  routeKey: "r",
  result: { text, toolCalls: [], usage: { inputTokens: 1, outputTokens: 1 }, finishReason: "stop" },
});

function setup(
  outcome: RouteOutcome,
  { stopAfter, memory = "" }: { stopAfter?: number; memory?: string } = {},
) {
  const saved: string[] = [];
  const runs: string[] = [];
  const requests: string[] = [];
  let pauses = 0;
  const ports: ReplyPorts = {
    model: {
      generate: (request) => {
        requests.push(request.messages[0]?.content ?? "");
        return Promise.resolve(outcome);
      },
    },
    prepare: (content) =>
      Promise.resolve({
        id: content === undefined ? undefined : "u1",
        history: [{ role: "user", content: "hi" }],
        memory: memory,
      }),
    saveReply: (text) => {
      saved.push(text);
      return Promise.resolve("a1");
    },
    recordRun: ({ status }) => {
      runs.push(status);
      return Promise.resolve();
    },
    isStopped: () => stopAfter !== undefined && pauses >= stopAfter,
    pause: () => {
      pauses += 1;
      return Promise.resolve();
    },
  };
  return { ports, saved, requests, runs };
}

async function collect(events: AsyncGenerator<ChatEvent, void>): Promise<ChatEvent[]> {
  const all: ChatEvent[] = [];
  for await (const event of events) all.push(event);
  return all;
}

describe("chat reply", () => {
  it("streams the reply in pieces and saves it once", async () => {
    const text = "A longer reply that arrives in several pieces.";
    const { ports, saved, runs } = setup(ok(text));
    const events = await collect(replyEvents("hi", ports));
    const pieces = events.flatMap((event) => ("text" in event ? [event.text] : []));
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.join("")).toBe(text);
    expect(events[0]).toEqual({ type: "user", id: "u1" });
    expect(events.at(-1)).toEqual({ type: "done", id: "a1" });
    expect(runs).toEqual(["completed"]);
    expect(saved).toEqual([text]);
  });

  it("gives the model the owner's memory as part of the system prompt", async () => {
    const { ports, requests } = setup(ok("ok"), { memory: "<memory>\n- short answers\n</memory>" });
    await collect(replyEvents("hi", ports));
    expect(requests[0]).toContain("short answers");
  });

  it("answers again without storing another owner message", async () => {
    const { ports, saved } = setup(ok("Again."));
    const events = await collect(replyEvents(undefined, ports));
    expect(events.some((event) => event.type === "user")).toBe(false);
    expect(saved).toEqual(["Again."]);
  });

  it("keeps the partial text when stopped", async () => {
    const { ports, saved } = setup(ok("x".repeat(100)), { stopAfter: 2 });
    const events = await collect(replyEvents("hi", ports));
    expect(events.at(-1)).toEqual({ type: "stopped", id: "a1" });
    expect(saved).toEqual(["x".repeat(24)]);
  });

  it("reports quota exhaustion with the reset time", async () => {
    const resetAt = new Date("2026-03-10T05:45:00Z");
    const { ports, saved } = setup({ status: "quota_exhausted", resetAt });
    const events = await collect(replyEvents("hi", ports));
    expect(events.at(-1)).toEqual({ type: "quota", resetAt: resetAt.toISOString() });
    expect(saved).toEqual([]);
  });

  it("turns provider failure into an error event without echoing details", async () => {
    const lastError = new ProviderError("provider_error", "secret upstream detail", false);
    const { ports } = setup({ status: "failed", lastError });
    const events = await collect(replyEvents("hi", ports));
    const last = events.at(-1);
    expect(last?.type).toBe("error");
    expect(JSON.stringify(last)).not.toContain("upstream");
  });

  it("saves the partial reply when the client cancels the stream", async () => {
    let isStopped = false;
    const { ports, saved } = setup(ok("y".repeat(200)));
    const stoppable: ReplyPorts = { ...ports, isStopped: () => isStopped };
    const stream = toEventStream(replyEvents("hi", stoppable), () => {
      isStopped = true;
    });
    const reader = stream.getReader();
    await reader.read();
    await reader.read();
    await reader.cancel();
    expect(saved).toHaveLength(1);
    expect(saved[0]?.length).toBeLessThan(200);
  });
});

describe("stream finish hook", () => {
  async function drain(stream: ReadableStream<Uint8Array>) {
    const reader = stream.getReader();
    while (!(await reader.read()).done) {
      // read to the end
    }
  }

  it("runs once when the reply completes", async () => {
    const { ports } = setup(ok("short"));
    let finished = 0;
    await drain(
      toEventStream(
        replyEvents("hi", ports),
        () => undefined,
        () => {
          finished += 1;
        },
      ),
    );
    expect(finished).toBe(1);
  });

  it("runs when the client stops the reply", async () => {
    const { ports } = setup(ok("y".repeat(200)));
    let finished = 0;
    const reader = toEventStream(
      replyEvents("hi", ports),
      () => undefined,
      () => {
        finished += 1;
      },
    ).getReader();
    await reader.read();
    await reader.cancel();
    expect(finished).toBeGreaterThanOrEqual(1);
  });
});
