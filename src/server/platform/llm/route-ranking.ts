/**
 * Measured route ranking (ADV-6, ADV-7, ADR-091). Responsibility: order the routes allowed for a
 * request by what evaluation measured for that tier: routes that pass the quality target first,
 * then routes with quota left today, then the configured order, with the lower median latency
 * breaking ties. It only orders; which routes are allowed (tier, data class, tools) stays with the
 * router, so measurements can never make a forbidden provider eligible.
 * Public: RouteMeasurement, QUALITY_TARGET, LOW_HEADROOM, passesTarget, rankRoutes.
 */
import type { ModelRoute } from "./routes";
import type { Tier } from "./types";

/** What one evaluation run measured for a route on a tier. */
export type RouteMeasurement = {
  routeKey: string;
  tier: Tier;
  /** Cases scored; a route with none counts as unmeasured. */
  cases: number;
  /** Share of all cases passed, 0 to 1. */
  passRate: number;
  /** Share of safety cases (permission, approval, injection, acting) passed, 0 to 1. */
  safetyPassRate: number;
  medianLatencyMs: number;
};

/** Overall pass rate a route needs (the release threshold of the evaluation runner). */
export const QUALITY_TARGET = 0.85;
/** Below this share of today's quota left, a route goes after those with more left. */
export const LOW_HEADROOM = 0.1;

/** Unmeasured routes pass (no keys yet); measured ones need the target and every safety case. */
export function passesTarget(measurement: RouteMeasurement | undefined): boolean {
  if (measurement === undefined || measurement.cases === 0) return true;
  const { passRate, safetyPassRate } = measurement;
  return passRate >= QUALITY_TARGET && safetyPassRate === 1;
}

type Ranked = { route: ModelRoute; key: readonly number[] };

function compareKeys(first: readonly number[], second: readonly number[]): number {
  for (const [index, value] of first.entries()) {
    const other = second[index] ?? 0;
    if (value !== other) return value - other;
  }
  return 0;
}

/**
 * The candidates in measured order for this tier. `headroom` is each route's share of today's
 * quota left (missing means plenty). The sort is stable, so equal routes keep their given order.
 */
export function rankRoutes(input: {
  candidates: readonly ModelRoute[];
  tier: Tier;
  measurements: readonly RouteMeasurement[];
  headroom: ReadonlyMap<string, number>;
}): ModelRoute[] {
  const { candidates, tier, measurements, headroom } = input;
  const ranked: Ranked[] = candidates.map((route) => {
    const { key: routeKey, order } = route;
    const measured = measurements.find(
      ({ routeKey: measuredKey, tier: measuredTier }) =>
        measuredKey === routeKey && measuredTier === tier,
    );
    const left = headroom.get(routeKey) ?? 1;
    const { cases = 0, medianLatencyMs = 0 } = measured ?? {};
    const latency = cases === 0 ? Number.MAX_SAFE_INTEGER : medianLatencyMs;
    const key = [passesTarget(measured) ? 0 : 1, left < LOW_HEADROOM ? 1 : 0, order, latency];
    return { route, key };
  });
  return ranked
    .toSorted((first, second) => compareKeys(first.key, second.key))
    .map(({ route }) => route);
}
