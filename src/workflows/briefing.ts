/**
 * Briefing workflow (BRF-1, BRF-2; architecture 07 section 2; ADR-074). Responsibility: prepare the
 * daily briefing or weekly review an automation run asked for and tell the owner it is ready. Input
 * is the kind and the automation run's id. It runs outside the automation run's transaction, so a
 * slow source never holds that transaction open; a retry replaces the same period's briefing and
 * notifies at most once per run. Public: createBriefingHandler(deps), runBriefingWork.
 */
import { z } from "zod";
import { BRIEFING_KIND_VALUES } from "@/contracts/briefings";
import {
  briefingDepsFor,
  sendBriefing,
  type BriefingDeps,
} from "@/server/modules/briefings/service";
import { PermanentWorkflowError, type WorkflowHandler } from "@/server/modules/workflows/service";

const inputSchema = z.object({ kind: z.enum(BRIEFING_KIND_VALUES), runId: z.uuid() });

export function createBriefingHandler(depsFor: (userId: string) => BriefingDeps): WorkflowHandler {
  return async ({ userId, input }) => {
    const { success, data } = inputSchema.safeParse(input);
    if (!success) {
      throw new PermanentWorkflowError("invalid_input");
    }
    await sendBriefing(depsFor(userId), data);
  };
}

export const runBriefingWork = createBriefingHandler(briefingDepsFor);
