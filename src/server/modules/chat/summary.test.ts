import { describe, expect, it } from "vitest";
import { cleanSummary } from "./summary";

describe("cleanSummary", () => {
  it("trims, refuses empty text and cuts long text at a word boundary", () => {
    expect(cleanSummary("  The owner asked for a plan.  ")).toBe("The owner asked for a plan.");
    expect(cleanSummary(" \n ")).toBeUndefined();
    const long = cleanSummary("word ".repeat(2000)) ?? "";
    expect(long.length).toBeLessThanOrEqual(4000);
    expect(long.endsWith("word")).toBe(true);
  });
});
