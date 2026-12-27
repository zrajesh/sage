/**
 * What waits for the owner (design 03, ADR-182). Responsibility: one read of the counts the
 * shell shows as badges, each counted by the module that owns the records and matching the screen
 * the badge leads to. Public: attentionCounts, FAILED_RUNS_WINDOW_MS. Takes a transaction from
 * withOwner().
 */
import type { AttentionCounts } from "@/contracts/attention";
import { countPendingApprovals } from "@/server/modules/approvals/service";
import { countMemoriesToReview } from "@/server/modules/memory/service";
import { countTasksDueToday } from "@/server/modules/tasks/service";
import { countFailedRunsSince, countWorkingRuns } from "@/server/modules/usage/service";
import type { Tx } from "@/server/platform/db/tx";
import * as repository from "./repository";

/** Failures older than a day are history on the Errors tab, not news for the badge. */
export const FAILED_RUNS_WINDOW_MS = 24 * 60 * 60 * 1000;

export async function attentionCounts(tx: Tx, now: Date): Promise<AttentionCounts> {
  // One transaction runs one query at a time, so the counts are read in turn.
  const tasksDueToday = await countTasksDueToday(tx);
  const memoriesToReview = await countMemoriesToReview(tx);
  const failedRuns = await countFailedRunsSince(
    tx,
    new Date(now.getTime() - FAILED_RUNS_WINDOW_MS),
  );
  const pendingApprovals = await countPendingApprovals(tx, now);
  const unreadNotifications = await repository.countUnread(tx);
  const workingRuns = await countWorkingRuns(tx);
  return {
    tasksDueToday,
    memoriesToReview,
    failedRuns,
    pendingApprovals,
    unreadNotifications,
    workingRuns,
  };
}
