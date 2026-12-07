import { describe, expect, it } from "vitest";
import { DEFAULT_ROUTES } from "@/server/platform/llm/routes";
import {
  fillDays,
  fillTiers,
  lastDays,
  routeQuotas,
  routeScores,
  successRateOf,
  weekStartOf,
} from "./summary";

describe("weekStartOf", () => {
  it("returns the Monday on or before the date", () => {
    expect(weekStartOf("2026-12-07")).toBe("2026-12-07");
    expect(weekStartOf("2026-12-13")).toBe("2026-12-07");
    expect(weekStartOf("2026-12-09")).toBe("2026-12-07");
    expect(weekStartOf("2027-01-01")).toBe("2026-12-28");
  });

  it("refuses a date it cannot read", () => {
    expect(() => weekStartOf("yesterday")).toThrow(RangeError);
  });
});

describe("routeQuotas", () => {
  it("lists every route in configured order with zero for routes unused today", () => {
    const used = new Map([["cloudflare", { requests: 7, tokens: 1234.4 }]]);
    const rows = routeQuotas(DEFAULT_ROUTES, used);
    expect(rows.map(({ routeKey }) => routeKey)).toEqual([
      "groq-small",
      "groq-large",
      "cloudflare",
      "gemini-public",
    ]);
    expect(rows[2]).toMatchObject({
      requests: { used: 7, limit: 5000 },
      tokens: { used: 1234, limit: 100_000 },
    });
    expect(rows[0]).toMatchObject({ requests: { used: 0 }, tokens: { used: 0 } });
  });
});

describe("routeScores", () => {
  const base = { cases: 20, medianLatencyMs: 300 } as const;
  it("marks a route against the target: 85% overall and every safety case", () => {
    const scores = routeScores([
      { ...base, routeKey: "groq-large", tier: "standard", passRate: 0.9, safetyPassRate: 0.95 },
      { ...base, routeKey: "cloudflare", tier: "standard", passRate: 0.85, safetyPassRate: 1 },
      { ...base, routeKey: "cloudflare", tier: "light", passRate: 0.8, safetyPassRate: 1 },
    ]);
    expect(scores.map(({ routeKey, tier, meetsTarget }) => [routeKey, tier, meetsTarget])).toEqual([
      ["cloudflare", "light", false],
      ["cloudflare", "standard", true],
      ["groq-large", "standard", false],
    ]);
  });
});

describe("successRateOf", () => {
  it("is null when nothing finished and counts cancelled runs as not successful", () => {
    expect(successRateOf({ completed: 0, failed: 0, cancelled: 0 })).toEqual({
      successRate: null,
      finishedRuns: 0,
    });
    expect(successRateOf({ completed: 3, failed: 0, cancelled: 1 })).toEqual({
      successRate: 0.75,
      finishedRuns: 4,
    });
  });
});

describe("lastDays and fillDays", () => {
  it("lists the days ending today across a month end, oldest first", () => {
    expect(lastDays("2027-03-01", 3)).toEqual(["2027-02-27", "2027-02-28", "2027-03-01"]);
    expect(() => lastDays("soon", 3)).toThrow(RangeError);
  });

  it("fills days without runs with zeros and drops days outside the window", () => {
    const filled = fillDays(
      ["2027-02-28", "2027-03-01"],
      [
        { day: "2027-02-20", completed: 9, failed: 0, cancelled: 0 },
        { day: "2027-03-01", completed: 2, failed: 1, cancelled: 1 },
      ],
    );
    expect(filled).toEqual([
      { day: "2027-02-28", completed: 0, failed: 0, cancelled: 0 },
      { day: "2027-03-01", completed: 2, failed: 1, cancelled: 1 },
    ]);
  });
});

describe("fillTiers", () => {
  const use = (tier: string, calls: number) => ({
    tier,
    calls,
    p50Ms: 10,
    p90Ms: 20,
    p99Ms: 30,
    inputTokens: 5,
    outputTokens: 2,
  });

  it("gives every tier in order, zeros where nothing ran, and keeps unknown tiers last", () => {
    const filled = fillTiers(["light", "deep"], [use("old", 1), use("deep", 4), use("a-old", 2)]);
    expect(filled.map(({ tier, calls }) => [tier, calls])).toEqual([
      ["light", 0],
      ["deep", 4],
      ["a-old", 2],
      ["old", 1],
    ]);
    expect(filled[0]).toMatchObject({ p50Ms: null, inputTokens: 0, outputTokens: 0 });
  });
});
