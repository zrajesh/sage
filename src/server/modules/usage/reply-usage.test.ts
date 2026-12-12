import { describe, expect, it } from "vitest";
import { replyUsageOf } from "./reply-usage";

describe("replyUsageOf", () => {
  it("is null when no model answered", () => {
    expect(replyUsageOf([])).toBeNull();
  });

  it("adds each route's share of its own daily token limit", () => {
    const usage = replyUsageOf([
      { routeKey: "groq-large", tokens: 2000 },
      { routeKey: "cloudflare", tokens: 1000 },
    ]);
    expect(usage).toEqual({
      models: ["openai/gpt-oss-120b", "glm-4.7-flash"],
      tokens: 3000,
      quotaPercent: 2,
    });
  });

  it("shows the key of a route no longer configured and counts no share for it", () => {
    expect(replyUsageOf([{ routeKey: "retired", tokens: 50 }])).toEqual({
      models: ["retired"],
      tokens: 50,
      quotaPercent: 0,
    });
  });
});
