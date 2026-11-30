import { describe, expect, it } from "vitest";
import { formatDuration, runError, runTitle, runTrigger } from "./run-format";

describe("run wording", () => {
  it("formats durations in ms, seconds and minutes", () => {
    expect(formatDuration(850)).toBe("850 ms");
    expect(formatDuration(1500)).toBe("1.5 s");
    expect(formatDuration(120_000)).toBe("2 min");
    expect(formatDuration(125_000)).toBe("2 min 5 s");
  });

  it("names chat replies and background work", () => {
    expect(runTitle("stream")).toBe("Chat reply");
    expect(runTitle("workflow")).toBe("Background work");
    expect(runTrigger({ driver: "stream", conversationId: "c" })).toBe("You, in chat");
    expect(runTrigger({ driver: "workflow", conversationId: null })).toBe("Schedule or automation");
  });

  it("explains known error codes and shows unknown ones as they are", () => {
    expect(runError("quota_exhausted").category).toBe("Quota");
    expect(runError("no_route").category).toBe("Model");
    expect(runError("disk_full")).toEqual({ category: "Other", text: "disk full" });
  });
});
