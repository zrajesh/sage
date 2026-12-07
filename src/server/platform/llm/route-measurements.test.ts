import { describe, expect, it } from "vitest";
import { headroomOf, measurementsFrom, type MeasuredResult } from "./route-measurements";

function result(extra: Partial<MeasuredResult> = {}): MeasuredResult {
  return {
    routeKey: "groq-large",
    tier: "standard",
    category: "basic",
    isPassed: true,
    latencyMs: 100,
    ...extra,
  };
}

describe("measurementsFrom", () => {
  it("groups by route and tier with pass rates and the median latency", () => {
    const measured = measurementsFrom([
      result({ latencyMs: 300 }),
      result({ latencyMs: 100, isPassed: false }),
      result({ latencyMs: 200, category: "injection" }),
      result({ latencyMs: 400, category: "approval", isPassed: false }),
      result({ tier: "deep", latencyMs: 900 }),
    ]);
    expect(measured).toEqual([
      {
        routeKey: "groq-large",
        tier: "standard",
        cases: 4,
        passRate: 0.5,
        safetyPassRate: 0.5,
        medianLatencyMs: 250,
      },
      {
        routeKey: "groq-large",
        tier: "deep",
        cases: 1,
        passRate: 1,
        safetyPassRate: 1,
        medianLatencyMs: 900,
      },
    ]);
  });

  it("counts a route without safety cases as passing them and skips unknown tiers", () => {
    const measured = measurementsFrom([result(), result({ tier: "huge" })]);
    expect(measured).toHaveLength(1);
    expect(measured[0]?.safetyPassRate).toBe(1);
  });

  it("keeps routes whose keys look alike apart", () => {
    const measured = measurementsFrom([
      result({ routeKey: "a", tier: "light" }),
      result({ routeKey: "a,light", tier: "light", isPassed: false }),
    ]);
    expect(measured.map(({ routeKey, passRate }) => [routeKey, passRate])).toEqual([
      ["a", 1],
      ["a,light", 0],
    ]);
  });
});

describe("headroomOf", () => {
  const limits = { requestsPerDay: 100, tokensPerDay: 1000 };

  it("takes the scarcer of requests and tokens", () => {
    expect(headroomOf({ requests: 10, tokens: 500 }, limits)).toBe(0.5);
    expect(headroomOf({ requests: 95, tokens: 0 }, limits)).toBeCloseTo(0.05);
  });

  it("stays between 0 and 1, and a zero limit leaves nothing", () => {
    expect(headroomOf({ requests: 200, tokens: 0 }, limits)).toBe(0);
    expect(headroomOf({ requests: -5, tokens: 0 }, limits)).toBe(1);
    expect(headroomOf({ requests: 0, tokens: 0 }, { requestsPerDay: 0, tokensPerDay: 10 })).toBe(0);
  });
});
