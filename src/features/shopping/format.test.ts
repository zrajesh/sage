import { describe, expect, it } from "vitest";
import { estimateLine, parseBudget, progressAnnouncement, splitList, stepText } from "./format";

describe("shopping wording", () => {
  it("states the estimate as a worst case", () => {
    expect(estimateLine({ tokens: 74_000, searchCredits: 2, pages: 12 })).toBe(
      "About 74,000 tokens at most · 2 search credits · up to 12 pages read",
    );
  });

  it("reads a rupee budget and refuses text that is not an amount", () => {
    expect(parseBudget("")).toBeNull();
    expect(parseBudget("₹10,000")).toEqual({ max: 10_000 });
    expect(parseBudget("2499.50")).toEqual({ max: 2499.5 });
    expect(parseBudget("ten thousand")).toBeUndefined();
    expect(parseBudget("0")).toBeUndefined();
    expect(parseBudget("-5")).toBeUndefined();
  });

  it("splits a comma list without empties or repeats", () => {
    expect(splitList(" long battery, ,ANC, long battery ")).toEqual(["long battery", "ANC"]);
  });

  it("counts pages while reading", () => {
    expect(stepText({ step: "read", pagesRead: 3, pagesFound: 9 })).toBe(
      "Reading store and review pages (3 of 9)",
    );
  });
  it("announces the step while running and how the run ended", () => {
    const counts = { pagesRead: 2, pagesFound: 5 };
    expect(progressAnnouncement({ status: "running", step: "read", ...counts })).toBe(
      "Reading store and review pages (2 of 5)",
    );
    expect(progressAnnouncement({ status: "done", step: "done", ...counts })).toBe(
      "Comparison finished",
    );
  });
});
