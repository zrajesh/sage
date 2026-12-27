/**
 * Today's model quota for the shell (design 03 section 3, ADR-183). Responsibility: each route's use
 * of its daily limits, the share of chat reply quota gone, and when the windows reset, without
 * reading the rest of the monitoring summary. Public: readQuotaToday, replyShareUsedOf.
 */
import type { QuotaToday } from "@/contracts/quota";
import { ownerTimeZone } from "@/server/modules/access/service";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { windowEndOf, windowStartOf } from "@/server/platform/llm/quota-ledger";
import { headroomOf, readDailyUse } from "@/server/platform/llm/route-measurements";
import { DEFAULT_ROUTES, type ModelRoute } from "@/server/platform/llm/routes";
import { routeQuotas } from "./summary";

const NO_USE = { requests: 0, tokens: 0 };

/** One less the most headroom on a standard-tier route; no such route means nothing is left. */
export function replyShareUsedOf(
  routes: readonly ModelRoute[],
  used: ReadonlyMap<string, { requests: number; tokens: number }>,
): number {
  const headrooms = routes
    .filter(({ tiers }) => tiers.includes("standard"))
    .map(({ key, limits }) => headroomOf(used.get(key) ?? NO_USE, limits));
  return 1 - Math.max(0, ...headrooms);
}

export async function readQuotaToday(
  db: Db,
  input: { userId: string; now: Date },
): Promise<QuotaToday> {
  const { userId, now } = input;
  const [timeZone, used] = await Promise.all([
    withOwner(db, userId, (tx) => ownerTimeZone(tx)),
    readDailyUse(db, now),
  ]);
  return {
    timeZone,
    resetsAt: windowEndOf(windowStartOf(now)).toISOString(),
    replyShareUsed: replyShareUsedOf(DEFAULT_ROUTES, used),
    routes: routeQuotas(DEFAULT_ROUTES, used).map(({ routeKey, model, requests, tokens }) => ({
      routeKey,
      model,
      requests,
      tokens,
    })),
  };
}
