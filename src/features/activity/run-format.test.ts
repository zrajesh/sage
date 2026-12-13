import { describe, expect, it } from "vitest";
import { formatDuration, runCodeNote, runError, runTitle, runTrigger } from "./run-format";

describe("run wording", () => {
  it("formats durations in ms, seconds and minutes", () => {
    expect(formatDuration(850)).toBe("850 ms");
    expect(formatDuration(1500)).toBe("1.5 s");
    expect(formatDuration(120_000)).toBe("2 min");
    expect(formatDuration(999.6)).toBe("1 s");
    expect(formatDuration(59_960)).toBe("1 min");
    expect(formatDuration(119_600)).toBe("2 min");
    expect(formatDuration(125_000)).toBe("2 min 5 s");
  });

  it("names chat replies and background work", () => {
    const general = { profile: "general", parentRunId: null };
    expect(runTitle({ driver: "stream", ...general })).toBe("Chat reply");
    expect(runTitle({ driver: "workflow", ...general })).toBe("Background work");
    expect(runTrigger({ driver: "stream", conversationId: "c", ...general })).toBe("You, in chat");
    expect(runTrigger({ driver: "workflow", conversationId: null, ...general })).toBe(
      "Schedule or automation",
    );
  });

  it("names specialist runs and sub-runs after their profile (ADR-085)", () => {
    const sub = { driver: "workflow", profile: "research", parentRunId: "p", conversationId: null };
    expect(runTitle(sub)).toBe("Research sub-run");
    expect(runTitle({ ...sub, parentRunId: null })).toBe("Research work");
    expect(runTitle({ ...sub, profile: "unknown" })).toBe("Background sub-run");
    expect(runTrigger(sub)).toBe("Delegated by another run");
  });

  it("explains known error codes and shows unknown ones as they are", () => {
    expect(runError("quota_exhausted").category).toBe("Quota");
    expect(runError("no_route").category).toBe("Model");
    expect(runError("disk_full")).toEqual({ category: "Other", text: "disk full" });
  });
});

describe("runCodeNote", () => {
  it("shows a service wait only while the run waits, never as an error", () => {
    expect(runCodeNote({ status: "awaiting_quota", errorCode: "rate_limited" })).toBe(
      "Waiting for a service limit",
    );
    expect(runCodeNote({ status: "cancelled", errorCode: "rate_limited" })).toBeNull();
    expect(runCodeNote({ status: "completed", errorCode: null })).toBeNull();
  });

  it("names the category of a real error", () => {
    expect(runCodeNote({ status: "failed", errorCode: "limit_iterations" })).toBe("Limit error");
    expect(runCodeNote({ status: "awaiting_quota", errorCode: "quota_exhausted" })).toBe(
      "Quota error",
    );
  });
});
