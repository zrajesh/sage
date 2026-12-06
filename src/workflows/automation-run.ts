/**
 * Automation run workflow (AUT-1, AUT-4; architecture 07 section 2; ADR-043). Responsibility: wake a
 * planned automation run at its time and carry it out once. Input is the run id only. The action runs
 * in the same transaction that marks the run completed, so a retry after a crash never acts twice.
 * Public: runAutomation, runAutomationAction.
 */
import { z } from "zod";
import { runOccurrence, type ActionRunner } from "@/server/modules/automations/service";
import { startResearch } from "@/server/modules/research/service";
import { createTask } from "@/server/modules/tasks/service";
import { createTaskBodySchema } from "@/contracts/tasks";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { PermanentWorkflowError, type WorkflowHandler } from "@/server/modules/workflows/service";

const inputSchema = z.object({ runId: z.uuid() });

/**
 * The actions an automation can take, each through its module's service. A research monitor
 * starts a new research run in the run's transaction, so a retried run never starts two (ADR-069).
 */
export const runAutomationAction: ActionRunner = async (tx, { userId, action }) => {
  if (action.type === "research") {
    const { topic, depth, collectionId } = action;
    const input = { topic, depth, monitorWeekly: false, collectionId };
    return await startResearch(tx, { userId, input });
  }
  const { title } = action;
  return await createTask(tx, { userId, body: createTaskBodySchema.parse({ title }) });
};

export const runAutomation: WorkflowHandler = async ({ userId, input }) => {
  const { success, data } = inputSchema.safeParse(input);
  if (!success) {
    throw new PermanentWorkflowError("invalid_input");
  }
  await withOwner(getDb(), userId, (tx) =>
    runOccurrence(tx, { userId, runId: data.runId, runAction: runAutomationAction }),
  );
};
