/**
 * Shopping run workflow (SHOP-1 to SHOP-8, ADR-076). Responsibility: run one slice of a shopping run
 * with the configured model router, web search and guarded page fetcher. Input is the run's id only.
 * A slice that waits for quota or hands off is queued again by `resumeAt` without using an attempt;
 * a provider failure throws so the dispatcher retries with backoff, and a run whose last attempt
 * fails is marked failed. Public: createShoppingRunHandler(deps), runShoppingWork, shoppingRunBuried.
 */
import * as z from "zod/mini";
import { removeResearchReport, saveResearchReport } from "@/server/modules/knowledge/service";
import {
  failUnfinishedShopping,
  runShoppingSlice,
  type ShoppingSliceDeps,
} from "@/server/modules/shopping/service";
import {
  PermanentWorkflowError,
  type BuriedHandlers,
  type WorkflowHandler,
} from "@/server/modules/workflows/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { log } from "@/server/platform/http/logger";
import { getChatModel } from "@/server/platform/llm/chat-model";
import { createProviders } from "@/server/platform/providers";

const inputSchema = z.object({ runId: z.uuid() });

export function createShoppingRunHandler(deps: () => ShoppingSliceDeps): WorkflowHandler {
  return async (job) => {
    const { success, data } = inputSchema.safeParse(job.input);
    if (!success) {
      throw new PermanentWorkflowError("invalid_input");
    }
    const { runId } = data;
    const slice = deps();
    try {
      const result = await runShoppingSlice(slice, job, runId);
      log("info", "shopping.slice_ended", { runId, result });
    } catch (error: unknown) {
      const { isLastAttempt = false, userId } = job;
      if (isLastAttempt) {
        // No attempt follows: the run must not stay "running" for ever.
        await withOwner(slice.db, userId, (tx) => failUnfinishedShopping(tx, runId));
      }
      throw error;
    }
  };
}

let shared: ShoppingSliceDeps | undefined;

export const runShoppingWork: WorkflowHandler = createShoppingRunHandler(() => {
  if (shared === undefined) {
    const { search, web } = createProviders(getConfig());
    shared = {
      ...{ db: getDb(), model: getChatModel(), search, web, now: () => new Date() },
      saveReport: async (userId, input) => (await saveResearchReport(userId, input)).document.id,
      removeReport: removeResearchReport,
    };
  }
  return shared;
});

/** Ends the run of buried shopping work: its last worker stopped without finishing. */
export const shoppingRunBuried: NonNullable<BuriedHandlers["shopping_run"]> = async (tx, job) => {
  const { success, data } = inputSchema.safeParse(job.input);
  if (success) {
    await failUnfinishedShopping(tx, data.runId);
  }
};
