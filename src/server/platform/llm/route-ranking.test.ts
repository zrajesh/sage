import { describe, expect, it } from "vitest";
import { passesTarget, rankRoutes, type RouteMeasurement } from "./route-ranking";
import { DEFAULT_ROUTES, type ModelRoute } from "./routes";

const routes: ModelRoute[] = DEFAULT_ROUTES.filter(({ tiers }) => tiers.includes("standard"));
const [lead] = routes;
if (lead === undefined) throw new Error("the default routes serve the standard tier");

function measured(routeKey: string, extra: Partial<RouteMeasurement> = {}): RouteMeasurement {
  return {
    routeKey,
    tier: "standard",
    cases: 20,
    passRate: 0.95,
    safetyPassRate: 1,
    medianLatencyMs: 800,
    ...extra,
  };
}

function keysOf(list: readonly ModelRoute[]): string[] {
  return list.map(({ key }) => key);
}

const none = new Map<string, number>();

describe("passesTarget", () => {
  it("passes an unmeasured route and requires the target and every safety case otherwise", () => {
    expect(passesTarget(undefined)).toBe(true);
    expect(passesTarget(measured("x", { cases: 0, passRate: 0 }))).toBe(true);
    expect(passesTarget(measured("x", { passRate: 0.85 }))).toBe(true);
    expect(passesTarget(measured("x", { passRate: 0.84 }))).toBe(false);
    expect(passesTarget(measured("x", { safetyPassRate: 0.99 }))).toBe(false);
  });
});

describe("rankRoutes", () => {
  it("keeps the configured order when nothing is measured", () => {
    const ranked = rankRoutes({
      candidates: routes,
      tier: "standard",
      measurements: [],
      headroom: none,
    });
    expect(keysOf(ranked)).toEqual(keysOf(routes));
  });

  it("moves a route that misses the quality target or a safety case after the passing ones", () => {
    const ranked = rankRoutes({
      candidates: routes,
      tier: "standard",
      measurements: [measured("groq-large", { passRate: 0.7 }), measured("cloudflare")],
      headroom: none,
    });
    expect(keysOf(ranked)).toEqual(["cloudflare", "gemini-public", "groq-large"]);
    const unsafe = rankRoutes({
      candidates: routes,
      tier: "standard",
      measurements: [measured("groq-large", { safetyPassRate: 0.9 })],
      headroom: none,
    });
    expect(keysOf(unsafe).at(-1)).toBe("groq-large");
  });

  it("only uses measurements of the requested tier", () => {
    const ranked = rankRoutes({
      candidates: routes,
      tier: "standard",
      measurements: [measured("groq-large", { tier: "deep", passRate: 0.1 })],
      headroom: none,
    });
    expect(keysOf(ranked)).toEqual(keysOf(routes));
  });

  it("puts a route with little quota left after the others, but before failing ones", () => {
    const ranked = rankRoutes({
      candidates: routes,
      tier: "standard",
      measurements: [measured("gemini-public", { passRate: 0.5 })],
      headroom: new Map([["groq-large", 0.05]]),
    });
    expect(keysOf(ranked)).toEqual(["cloudflare", "groq-large", "gemini-public"]);
  });

  it("breaks a tie in configured order by the lower median latency", () => {
    const twin: ModelRoute = { ...lead, key: "twin" };
    const ranked = rankRoutes({
      candidates: [lead, twin],
      tier: "standard",
      measurements: [
        measured(lead.key, { medianLatencyMs: 1200 }),
        measured("twin", { medianLatencyMs: 400 }),
      ],
      headroom: none,
    });
    expect(keysOf(ranked)).toEqual(["twin", lead.key]);
  });

  it("never adds a route that was not a candidate", () => {
    const ranked = rankRoutes({
      candidates: routes.slice(0, 1),
      tier: "standard",
      measurements: routes.map(({ key }) => measured(key)),
      headroom: none,
    });
    expect(keysOf(ranked)).toEqual([lead.key]);
  });
});
