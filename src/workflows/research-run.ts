/**
 * Research run workflow (RSH-1 to RSH-6, ADR-065). Responsibility: run one slice of a research run
 * with the configured model router, web search and guarded page fetcher. Input is the report's id
 * only. A slice that waits for quota or hands off is queued again by `resumeAt` without using an
 * attempt; a provider failure throws so the dispatcher retries with backoff, and a run whose last
 * attempt fails is marked failed. Public: createResearchRunHandler(deps), runResearchWork, researchRunBuried.
 */
import * as z from "zod/mini";
import {
  failUnfinishedResearch,
  runResearchSlice,
  type ResearchSliceDeps,
} from "@/server/modules/research/service";
import {
  PermanentWorkflowError,
  type BuriedHandlers,
  type WorkflowHandler,
} from "@/server/modules/workflows/service";
import { removeResearchReport, saveResearchReport } from "@/server/modules/knowledge/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { log } from "@/server/platform/http/logger";
import { getChatModel } from "@/server/platform/llm/chat-model";
import { createProviders } from "@/server/platform/providers";

const inputSchema = z.object({ reportId: z.uuid() });

export function createResearchRunHandler(deps: () => ResearchSliceDeps): WorkflowHandler {
  return async (job) => {
    const { success, data } = inputSchema.safeParse(job.input);
    if (!success) {
      throw new PermanentWorkflowError("invalid_input");
    }
    const { reportId } = data;
    const slice = deps();
    try {
      const result = await runResearchSlice(slice, job, reportId);
      log("info", "research.slice_ended", { reportId, result });
    } catch (error: unknown) {
      const { isLastAttempt = false, userId } = job;
      if (isLastAttempt) {
        // No attempt follows: the run must not stay "running" for ever.
        await withOwner(slice.db, userId, (tx) => failUnfinishedResearch(tx, reportId));
      }
      throw error;
    }
  };
}

let shared: ResearchSliceDeps | undefined;

export const runResearchWork: WorkflowHandler = createResearchRunHandler(() => {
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

/** Ends the run of buried research work: its last worker stopped without finishing. */
export const researchRunBuried: NonNullable<BuriedHandlers["research_run"]> = async (tx, job) => {
  const { success, data } = inputSchema.safeParse(job.input);
  if (success) {
    await failUnfinishedResearch(tx, data.reportId);
  }
};
