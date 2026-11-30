import { describe, expect, it } from "vitest";
import { applyEvent, reconnect } from "./run-reply";

describe("applyEvent", () => {
  it("accumulates streamed text", () => {
    const first = applyEvent({ type: "delta", text: "Hel" }, "");
    const second = applyEvent({ type: "delta", text: "lo" }, first.text);
    expect(second.phase).toEqual({ kind: "streaming", text: "Hello" });
  });

  it("keeps partial text when stopped, nothing when there is none", () => {
    expect(
      applyEvent({ type: "stopped", id: "a", citations: [], tools: [] }, "part").reply,
    ).toEqual({
      id: "a",
      text: "part",
      citations: [],
      tools: [],
    });
    expect(
      applyEvent({ type: "stopped", id: null, citations: [], tools: [] }, "").reply,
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
    expect(
      applyEvent({ type: "done", id: "a", citations: [citation], tools: [] }, "x [1]").reply,
    ).toEqual({
      id: "a",
      text: "x [1]",
      citations: [citation],
      tools: [],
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
