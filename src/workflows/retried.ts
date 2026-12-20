/**
 * Dead-letter retries of runs (WF-3, architecture 07 section 4; ADR-160). Responsibility: reopen the
 * run that a kind's work ended when it gave up, in the transaction that queues the work again, so
 * the retried work continues the run from its last checkpoint instead of finding it ended and doing
 * nothing. A run that ended any other way, or that newer work replaced, is not reopened and the retry
 * is refused. Input is the run's id only, as for the work itself.
 * Public: agentRunRetried, researchRunRetried, shoppingRunRetried.
 */
import * as z from "zod/mini";
import { reopenFailedResearch } from "@/server/modules/research/service";
import { reopenFailedShopping } from "@/server/modules/shopping/service";
import { reopenFailedRun } from "@/server/modules/usage/service";
import type { RetryHandler } from "@/server/modules/workflows/service";

const runInput = z.object({ runId: z.uuid() });
const reportInput = z.object({ reportId: z.uuid() });

export const agentRunRetried: RetryHandler = async (tx, job) => {
  const { success, data } = runInput.safeParse(job.input);
  return success && (await reopenFailedRun(tx, data.runId));
};

export const researchRunRetried: RetryHandler = async (tx, job) => {
  const { success, data } = reportInput.safeParse(job.input);
  return success && (await reopenFailedResearch(tx, data.reportId));
};

export const shoppingRunRetried: RetryHandler = async (tx, job) => {
  const { success, data } = runInput.safeParse(job.input);
  return success && (await reopenFailedShopping(tx, data.runId));
};
