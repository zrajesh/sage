import { describe, expect, it } from "vitest";
import type { ModelRoute } from "@/server/platform/llm/routes";
import { replyShareUsedOf } from "./quota-today";

function route(key: string, tiers: ModelRoute["tiers"]): ModelRoute {
  return {
    key,
    providerId: "simulated",
    model: "m",
    tiers,
    allowedClasses: ["public"],
    isToolCapable: true,
    maxInputTokens: 1000,
    limits: { requestsPerDay: 100, tokensPerDay: 1000 },
    order: 1,
  };
}

describe("replyShareUsedOf", () => {
  const routes = [
    route("a", ["standard"]),
    route("b", ["standard", "deep"]),
    route("c", ["light"]),
  ];

  it("follows the standard route with the most room left", () => {
    const used = new Map([
      ["a", { requests: 90, tokens: 0 }],
      ["b", { requests: 10, tokens: 600 }],
      ["c", { requests: 100, tokens: 1000 }],
    ]);
    expect(replyShareUsedOf(routes, used)).toBeCloseTo(0.6);
  });

  it("is zero when a standard route has no use today, and ignores other tiers", () => {
    const used = new Map([["a", { requests: 100, tokens: 1000 }]]);
    expect(replyShareUsedOf(routes, used)).toBe(0);
  });

  it("is all used when no route serves replies", () => {
    expect(replyShareUsedOf([route("c", ["light"])], new Map())).toBe(1);
  });
});
