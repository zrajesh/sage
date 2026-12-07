/**
 * Monitoring summary shaping (HOME-3, ADV-6). Responsibility: pure functions that turn stored
 * counts into what the monitoring screen shows: the Monday that starts the owner's week, each
 * route's quota use today, each route's latest scores against the quality target, and the success
 * rate of finished runs. Public: weekStartOf, routeQuotas, routeScores, successRateOf.
 */
import type { RouteQuota, RouteScore } from "@/contracts/monitoring";
import { passesTarget, type RouteMeasurement } from "@/server/platform/llm/route-ranking";
import type { ModelRoute } from "@/server/platform/llm/routes";

const DAY_MS = 86_400_000;

/** The Monday on or before a local date (YYYY-MM-DD), as YYYY-MM-DD. */
export function weekStartOf(today: string): string {
  const day = new Date(`${today}T00:00:00Z`);
  if (Number.isNaN(day.getTime())) throw new RangeError("weekStartOf needs a YYYY-MM-DD date");
  const daysSinceMonday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - daysSinceMonday * DAY_MS).toISOString().slice(0, 10);
}

/** One row per configured route, in configured order; a route with no use today shows zero. */
export function routeQuotas(
  routes: readonly ModelRoute[],
  used: ReadonlyMap<string, { requests: number; tokens: number }>,
): RouteQuota[] {
  return routes
    .toSorted((first, second) => first.order - second.order)
    .map(({ key, providerId, model, limits }) => {
      const { requests, tokens } = used.get(key) ?? { requests: 0, tokens: 0 };
      const { requestsPerDay, tokensPerDay } = limits;
      return {
        routeKey: key,
        providerId,
        model,
        requests: { used: Math.max(0, Math.round(requests)), limit: requestsPerDay },
        tokens: { used: Math.max(0, Math.round(tokens)), limit: tokensPerDay },
      };
    });
}

/** Latest measurements, ordered by route then tier, each marked against the quality target. */
export function routeScores(measurements: readonly RouteMeasurement[]): RouteScore[] {
  return measurements
    .toSorted((first, second) => {
      const { routeKey: firstRoute, tier: firstTier } = first;
      const { routeKey: secondRoute, tier: secondTier } = second;
      return firstRoute.localeCompare(secondRoute) || firstTier.localeCompare(secondTier);
    })
    .map((measurement) => {
      const { routeKey, tier, cases, passRate, safetyPassRate, medianLatencyMs } = measurement;
      return {
        routeKey,
        tier,
        cases,
        passRate,
        safetyPassRate,
        medianLatencyMs,
        meetsTarget: passesTarget(measurement),
      };
    });
}

/** Share of finished runs that completed; null when none finished. */
export function successRateOf(outcomes: { completed: number; failed: number; cancelled: number }): {
  successRate: number | null;
  finishedRuns: number;
} {
  const { completed, failed, cancelled } = outcomes;
  const finishedRuns = completed + failed + cancelled;
  return { successRate: finishedRuns === 0 ? null : completed / finishedRuns, finishedRuns };
}
