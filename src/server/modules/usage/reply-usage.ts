/**
 * Reply usage (CHAT-10). Responsibility: turn the tokens a reply used per model route into what the
 * conversation shows: the model names and the share of today's token limit. Pure; the route table
 * is configuration. A route no longer in the table shows its key and counts no share.
 * Public: replyUsageOf, RouteTokens.
 */
import type { ReplyUsage } from "@/contracts/chat";
import { DEFAULT_ROUTES, type ModelRoute } from "@/server/platform/llm/routes";

/** Tokens (input plus output) one reply used on one route, in the order the routes were used. */
export type RouteTokens = { routeKey: string; tokens: number };

export function replyUsageOf(
  parts: readonly RouteTokens[],
  routes: readonly ModelRoute[] = DEFAULT_ROUTES,
): ReplyUsage | null {
  if (parts.length === 0) {
    return null;
  }
  const byKey = new Map(routes.map((route) => [route.key, route]));
  const models: string[] = [];
  let tokens = 0;
  let quotaPercent = 0;
  for (const { routeKey, tokens: used } of parts) {
    const { model: name = routeKey, limits } = byKey.get(routeKey) ?? {};
    if (!models.includes(name)) {
      models.push(name);
    }
    tokens += used;
    const limit = limits?.tokensPerDay ?? 0;
    quotaPercent += limit > 0 ? (used / limit) * 100 : 0;
  }
  return { models, tokens, quotaPercent };
}
