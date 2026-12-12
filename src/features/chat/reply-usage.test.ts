import { describe, expect, it } from "vitest";
import { replyUsageText } from "./reply-usage";

describe("replyUsageText", () => {
  it("names the model, the tokens and the share of today's quota", () => {
    const usage = { models: ["openai/gpt-oss-120b"], tokens: 1234, quotaPercent: 0.617 };
    expect(replyUsageText(usage)).toBe(
      "openai/gpt-oss-120b · 1,234 tokens · 0.6 % of today's quota",
    );
  });

  it("never shows a used share as zero", () => {
    const usage = { models: ["glm-4.7-flash"], tokens: 1, quotaPercent: 0.001 };
    expect(replyUsageText(usage)).toBe("glm-4.7-flash · 1 token · under 0.1 % of today's quota");
  });

  it("lists every model a background answer used, the last one wrote it", () => {
    const usage = {
      models: ["openai/gpt-oss-120b", "glm-4.7-flash"],
      tokens: 40_000,
      quotaPercent: 24.6,
    };
    expect(replyUsageText(usage)).toBe(
      "openai/gpt-oss-120b, then glm-4.7-flash · 40,000 tokens · 25 % of today's quota",
    );
  });
});
