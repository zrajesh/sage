import { describe, expect, it } from "vitest";
import {
  currentStepText,
  estimateLine,
  isRunning,
  progressAnnouncement,
  stepLabel,
} from "./format";

const estimate = {
  depth: "standard" as const,
  questions: 5,
  sources: 15,
  tokens: 124_000,
  searchCredits: 5,
  minHours: 2,
  maxHours: 6,
};

describe("research wording", () => {
  it("states tokens, credits and the hours range", () => {
    expect(estimateLine(estimate)).toBe(
      "About 124,000 tokens · 5 search credits · may take 2–6 hours on free limits",
    );
  });

  it("says a short run finishes within an hour and a fixed one takes about", () => {
    expect(estimateLine({ ...estimate, minHours: 0, maxHours: 0.5, searchCredits: 1 })).toBe(
      "About 124,000 tokens · 1 search credit · should finish within an hour",
    );
    expect(estimateLine({ ...estimate, minHours: 3, maxHours: 3 })).toContain(
      "may take about 3 hours",
    );
    expect(estimateLine({ ...estimate, minHours: 0.5, maxHours: 2 })).toContain(
      "may take up to 2 hours",
    );
  });

  it("names each step and falls back for an unknown one", () => {
    expect(stepLabel("cross_check")).toBe("Comparing sources");
    expect(stepLabel("something_new")).toBe("Working");
    expect(currentStepText({ step: "done" })).toBe("Saving the report to Knowledge");
    expect(currentStepText({ step: "read" })).toBe("Reading sources and taking checked facts");
  });

  it("treats queued, running and quota waits as still running", () => {
    expect(isRunning({ status: "awaiting_quota" })).toBe(true);
    expect(isRunning({ status: "cancelled" })).toBe(false);
  });
  it("announces the step while running and how the run ended", () => {
    expect(progressAnnouncement({ status: "running", step: "read" })).toBe(
      "Reading sources and taking checked facts",
    );
    expect(progressAnnouncement({ status: "failed", step: "read" })).toBe("Research stopped");
    expect(progressAnnouncement({ status: "cancelled", step: "read" })).toBe("");
  });
});
