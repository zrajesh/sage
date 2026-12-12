import { describe, expect, it } from "vitest";
import { pendingSummary } from "@/server/modules/conversations/service";
import { estimateTokens } from "@/server/platform/llm/simulated-model";
import { cleanSummary, summaryMessages } from "./summary";

describe("cleanSummary", () => {
  it("trims, refuses empty text and cuts long text at a word boundary", () => {
    expect(cleanSummary("  The owner asked for a plan.  ")).toBe("The owner asked for a plan.");
    expect(cleanSummary(" \n ")).toBeUndefined();
    const long = cleanSummary("word ".repeat(2000)) ?? "";
    expect(long.length).toBeLessThanOrEqual(4000);
    expect(long.endsWith("word")).toBe(true);
  });
});

describe("summaryMessages", () => {
  it("fits the smallest route window even for the largest summary input", () => {
    const turns = Array.from({ length: 40 }, (_, index) => ({
      id: `m${index}`,
      role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: "<word> ".repeat(1000),
    }));
    const previous = "p".repeat(4000);
    const pending = pendingSummary(turns, {
      throughMessageId: "none",
      messageCount: 1,
      content: previous,
    });
    const messages = summaryMessages(previous, pending?.turns ?? []);
    const tokens = messages.reduce((sum, { content }) => sum + estimateTokens(content), 0);
    expect(tokens).toBeLessThan(6000);
  });
});
