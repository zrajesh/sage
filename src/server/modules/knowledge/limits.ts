/**
 * Knowledge write budgets (security section 7: rate limits on all writes). Responsibility: one
 * place that spends a per-owner budget for each kind of knowledge write, so a write reached
 * through another module (a project's status report or collection) spends the same budget as the
 * Knowledge screen's own routes. Public: spendKnowledgeBudget, KnowledgeBudget.
 */
import { getDb } from "@/server/platform/db/client";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";

const WINDOW_SECONDS = 600;

/** Writes allowed per owner in each 10-minute window, by kind of write. */
const BUDGETS = {
  collections: 30,
  upload: 30,
  url: 30,
  delete: 120,
  move: 120,
  retry: 30,
  reindex: 30,
  summary: 30,
} as const;

export type KnowledgeBudget = keyof typeof BUDGETS;

/** Spends one unit of the owner's budget; throws a 429 ApiError when it is used up. */
export async function spendKnowledgeBudget(userId: string, budget: KnowledgeBudget): Promise<void> {
  await enforceRateLimit(getDb(), {
    bucket: `knowledge:${budget}:${userId}`,
    limit: BUDGETS[budget],
    windowSeconds: WINDOW_SECONDS,
  });
}
