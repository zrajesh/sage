/**
 * Automation run workflow (AUT-1, AUT-4; architecture 07 section 2; ADR-043). Responsibility: wake a
 * planned automation run at its time and carry it out once. Input is the run id only. The action runs
 * in the same transaction that marks the run completed, so a retry after a crash never acts twice.
 * Public: runAutomation, runAutomationAction.
 */
import * as z from "zod/mini";
import { readMeetingStarts } from "@/server/modules/automations/meeting-reader";
import { runMeetingStarts } from "@/server/modules/automations/meeting-runs";
import { runOccurrence, type ActionRunner } from "@/server/modules/automations/service";
import { startResearch } from "@/server/modules/research/service";
import { createTask } from "@/server/modules/tasks/service";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import { createTaskBodySchema } from "@/contracts/tasks";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { PermanentWorkflowError, type WorkflowHandler } from "@/server/modules/workflows/service";

const inputSchema = z.object({ runId: z.uuid() });

/**
 * The actions an automation can take, each through its module's service. A research monitor
 * starts a new research run in the run's transaction, so a retried run never starts two (ADR-069).
 * A briefing is queued as its own work, keyed by the run, and prepared outside this transaction
 * (ADR-074); the run has no result to link until it is ready. A price check is queued the same way.
 */
export const runAutomationAction: ActionRunner = async (tx, { userId, runId, action }) => {
  if (action.type === "briefing") {
    const { kind } = action;
    const input = { kind, runId };
    await enqueueWorkflow(tx, { userId, kind: "briefing", subjectId: runId, input });
    return null;
  }
  if (action.type === "price_watch") {
    // Reads store pages: queued as its own work, never inside this transaction (ADR-078).
    await enqueueWorkflow(tx, { userId, kind: "price_check", subjectId: runId, input: { runId } });
    return null;
  }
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
  const { runId } = data;
  // A meeting run checks its meeting; the calendar is read before the run's transaction (ADR-115).
  const meetings = await runMeetingStarts(getDb(), {
    userId,
    runId,
    readMeetings: readMeetingStarts,
  });
  await withOwner(getDb(), userId, (tx) =>
    runOccurrence(tx, {
      ...{ userId, runId, runAction: runAutomationAction },
      ...(meetings === undefined ? {} : { meetings }),
    }),
  );
};
