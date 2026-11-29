import { describe, expect, it } from "vitest";
import { applyEvent } from "./run-reply";

describe("applyEvent", () => {
  it("accumulates streamed text", () => {
    const first = applyEvent({ type: "delta", text: "Hel" }, "");
    const second = applyEvent({ type: "delta", text: "lo" }, first.text);
    expect(second.phase).toEqual({ kind: "streaming", text: "Hello" });
  });

  it("keeps partial text when stopped, nothing when there is none", () => {
    expect(applyEvent({ type: "stopped", id: "a" }, "part").reply).toEqual({
      id: "a",
      text: "part",
    });
    expect(applyEvent({ type: "stopped", id: null }, "").reply).toBeUndefined();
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
