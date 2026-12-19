/**
 * Handed-off automation work (AUT-5, B4). Responsibility: report how the work an automation run
 * queued (a briefing or a price check) ended, so failing work counts towards the auto-pause.
 * Public: reportHandedOff, handedOffBuried.
 */
import * as z from "zod/mini";
import { endHandedOffRun } from "@/server/modules/automations/service";
import {
  PermanentWorkflowError,
  type BuriedHandlers,
  type WorkflowJob,
} from "@/server/modules/workflows/service";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";

const runInputSchema = z.object({ runId: z.uuid() });

/**
 * Runs the work of one automation run and records its outcome: success at once, failure only when
 * no attempt follows (the last attempt, or a permanent failure). The failure is still thrown, so
 * the dispatcher records it as usual.
 */
export async function reportHandedOff(
  db: Db,
  job: WorkflowJob & { runId: string },
  work: () => Promise<void>,
): Promise<void> {
  const { userId, runId, isLastAttempt = false } = job;
  try {
    await work();
  } catch (error: unknown) {
    if (isLastAttempt || error instanceof PermanentWorkflowError) {
      await withOwner(db, userId, (tx) => endHandedOffRun(tx, { userId, runId, isSuccess: false }));
    }
    throw error;
  }
  await withOwner(db, userId, (tx) => endHandedOffRun(tx, { userId, runId, isSuccess: true }));
}

/** Counts buried handed-off work (its last worker stopped without finishing) as a failure. */
export const handedOffBuried: NonNullable<BuriedHandlers["price_check"]> = async (tx, job) => {
  const { userId, input } = job;
  const { success, data } = runInputSchema.safeParse(input);
  if (success) {
    await endHandedOffRun(tx, { userId, runId: data.runId, isSuccess: false });
  }
};
