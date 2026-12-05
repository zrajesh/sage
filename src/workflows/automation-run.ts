/**
 * Automation run workflow (AUT-1, AUT-4; architecture 07 section 2; ADR-043). Responsibility: wake a
 * planned automation run at its time and carry it out once. Input is the run id only. The action runs
 * in the same transaction that marks the run completed, so a retry after a crash never acts twice.
 * Public: runAutomation, runAutomationAction.
 */
import { z } from "zod";
import { runOccurrence, type ActionRunner } from "@/server/modules/automations/service";
import { createTask } from "@/server/modules/tasks/service";
import { createTaskBodySchema } from "@/contracts/tasks";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { PermanentWorkflowError, type WorkflowHandler } from "@/server/modules/workflows/service";

const inputSchema = z.object({ runId: z.uuid() });

/** The actions an automation can take, each through its module's service. */
export const runAutomationAction: ActionRunner = async (tx, { userId, action }) => {
  // One action kind so far; the assistants of phase 6 (briefings, research) add their cases here.
  const body = createTaskBodySchema.parse({ title: action.title });
  return await createTask(tx, { userId, body });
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
