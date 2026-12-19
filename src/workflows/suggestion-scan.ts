/**
 * Suggestion scan workflow (PRO-1, ADR-083). Responsibility: run the detectors for the scan the
 * daily planner queued. Input is the scan's id. A retry runs the detectors again, which records the
 * same suggestions once (one per subject). Public: createSuggestionScanHandler(depsFor),
 * runSuggestionScan.
 */
import * as z from "zod/mini";
import { runScan, scanDepsFor, type ScanDeps } from "@/server/modules/suggestions/service";
import { PermanentWorkflowError, type WorkflowHandler } from "@/server/modules/workflows/service";

const inputSchema = z.object({ scanId: z.uuid() });

export function createSuggestionScanHandler(
  depsFor: (userId: string) => ScanDeps,
): WorkflowHandler {
  return async (job) => {
    const { userId, input } = job;
    const { success, data } = inputSchema.safeParse(input);
    if (!success) {
      throw new PermanentWorkflowError("invalid_input");
    }
    await runScan(depsFor(userId), data.scanId);
  };
}

export const runSuggestionScan = createSuggestionScanHandler(scanDepsFor);
