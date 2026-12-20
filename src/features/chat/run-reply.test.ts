import { describe, expect, it, vi } from "vitest";
import { postMessage } from "./api";
import { applyEvent, reconnect, runReply, type Phase } from "./run-reply";

vi.mock("./api", () => ({ postMessage: vi.fn() }));

/** A response whose event stream sends these frames and then closes. */
function streamOf(events: object[]): Response {
  const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

describe("applyEvent", () => {
  it("accumulates streamed text", () => {
    const first = applyEvent({ type: "delta", text: "Hel" }, "");
    const second = applyEvent({ type: "delta", text: "lo" }, first.text);
    expect(second.phase).toEqual({ kind: "streaming", text: "Hello" });
  });

  it("keeps partial text when stopped, nothing when there is none", () => {
    expect(
      applyEvent(
        { type: "stopped", id: "a", citations: [], tools: [], plan: null, usage: null },
        "part",
      ).reply,
    ).toEqual({
      id: "a",
      text: "part",
      citations: [],
      tools: [],
      plan: null,
      usage: null,
    });
    expect(
      applyEvent(
        { type: "stopped", id: null, citations: [], tools: [], plan: null, usage: null },
        "",
      ).reply,
    ).toBeUndefined();
  });

  it("hands over the verified citations with the finished reply", () => {
    const citation = {
      number: 1,
      chunkId: "0190a000-0000-7000-8000-000000000101",
      documentId: "0190a000-0000-7000-8000-000000000001",
      title: "Garden notes",
      page: null,
    };
    const usage = { models: ["openai/gpt-oss-120b"], tokens: 900, quotaPercent: 0.45 };
    expect(
      applyEvent(
        { type: "done", id: "a", citations: [citation], tools: [], plan: null, usage },
        "x [1]",
      ).reply,
    ).toEqual({
      id: "a",
      text: "x [1]",
      citations: [citation],
      tools: [],
      plan: null,
      usage,
    });
  });

  it("reports quota and errors as phases", () => {
    expect(applyEvent({ type: "quota", resetAt: "2026-03-10T05:45:00Z" }, "").phase.kind).toBe(
      "quota",
    );
    expect(applyEvent({ type: "error", message: "x" }, "").phase).toEqual({
      kind: "failed",
      message: "x",
    });
  });
});

describe("reconnect", () => {
  it("stops as soon as the history loads", async () => {
    let calls = 0;
    const isBack = await reconnect(() => {
      calls += 1;
      return Promise.resolve(calls === 2);
    }, 0);
    expect(isBack).toBe(true);
    expect(calls).toBe(2);
  });

  it("gives up after three tries", async () => {
    let calls = 0;
    const isBack = await reconnect(() => {
      calls += 1;
      return Promise.resolve(false);
    }, 0);
    expect(isBack).toBe(false);
    expect(calls).toBe(3);
  });
});

describe("runReply", () => {
  it("shows Stopped when the owner stops before the reply begins", async () => {
    const controller = new AbortController();
    controller.abort();
    const phases: Phase[] = [];
    const ignore = () => undefined;
    await runReply({
      id: "0190a000-0000-7000-8000-000000000001",
      body: { content: "Hello" },
      signal: controller.signal,
      handlers: {
        onPhase: (phase) => phases.push(phase),
        onUser: ignore,
        onReply: ignore,
        onReload: async () => await Promise.resolve(true),
      },
    });
    expect(phases.at(-1)).toEqual({ kind: "stopped" });
  });

  it("treats a stream that closes without an ending as dropped and reloads the history", async () => {
    vi.mocked(postMessage).mockResolvedValueOnce(streamOf([{ type: "delta", text: "Half a" }]));
    const phases: Phase[] = [];
    let reloads = 0;
    const ignore = () => undefined;
    await runReply({
      id: "0190a000-0000-7000-8000-000000000001",
      body: { content: "Hello" },
      signal: new AbortController().signal,
      handlers: {
        onPhase: (phase) => phases.push(phase),
        onUser: ignore,
        onReply: ignore,
        onReload: async () => {
          reloads += 1;
          return await Promise.resolve(true);
        },
      },
    });
    expect(phases).toContainEqual({ kind: "reconnecting" });
    expect(phases.at(-1)).toEqual({ kind: "idle" });
    expect(reloads).toBe(1);
  });

  it("does not reload after a stream that ended properly", async () => {
    vi.mocked(postMessage).mockResolvedValueOnce(
      streamOf([{ type: "error", message: "Sage could not answer." }]),
    );
    const phases: Phase[] = [];
    let reloads = 0;
    const ignore = () => undefined;
    await runReply({
      id: "0190a000-0000-7000-8000-000000000001",
      body: { content: "Hello" },
      signal: new AbortController().signal,
      handlers: {
        onPhase: (phase) => phases.push(phase),
        onUser: ignore,
        onReply: ignore,
        onReload: async () => {
          reloads += 1;
          return await Promise.resolve(true);
        },
      },
    });
    expect(phases.at(-1)).toEqual({ kind: "failed", message: "Sage could not answer." });
    expect(reloads).toBe(0);
  });
});

describe("runReply before the stream starts", () => {
  it("says a send the server never took was not sent, and reports it unsent", async () => {
    vi.mocked(postMessage).mockResolvedValueOnce(undefined);
    const phases: Phase[] = [];
    const ignore = () => undefined;
    const handlers = {
      onPhase: (phase: Phase) => phases.push(phase),
      onUser: ignore,
      onReply: ignore,
      onReload: async () => await Promise.resolve(true),
    };
    const signal = new AbortController().signal;
    const id = "0190a000-0000-7000-8000-000000000001";
    const sent = await runReply({ id, body: { content: "Hello" }, signal, handlers });
    expect(sent).toEqual({ isSent: false });
    expect(phases.at(-1)).toEqual({
      kind: "failed",
      message: "Sage could not send your message. Try again.",
    });
    vi.mocked(postMessage).mockResolvedValueOnce(undefined);
    await runReply({ id, body: { regenerate: true }, signal, handlers });
    expect(phases.at(-1)).toEqual({
      kind: "failed",
      message: "Sage could not get a reply. Your message is saved.",
    });
  });
});
