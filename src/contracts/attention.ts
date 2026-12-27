/**
 * What waits for the owner, counted for the shell's badges (design 03 sections 2 and 3, ADR-182, ADR-184).
 * Kept apart from the notification contracts so the shell's browser code loads only this.
 * Public: attentionCountsSchema, type AttentionCounts.
 */
import * as z from "zod/mini";

const count = z.int().check(z.minimum(0));

export const attentionCountsSchema = z.object({
  /** Open top-level tasks due or scheduled today or earlier: the Tasks Today view. */
  tasksDueToday: count,
  /** Memory candidates waiting in the review inbox. */
  memoriesToReview: count,
  /** Runs that failed in the last 24 hours. */
  failedRuns: count,
  /** Approval requests still open, as the approvals sheet lists them. */
  pendingApprovals: count,
  /** Unread in-app notifications (the bell's dot). */
  unreadNotifications: count,
  /** Runs queued or running now: the activity line under the top bar (ADR-184). */
  workingRuns: count,
});
export type AttentionCounts = z.infer<typeof attentionCountsSchema>;
