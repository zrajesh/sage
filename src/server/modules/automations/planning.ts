/**
 * Run planning per trigger (AUT-1, ADR-113). Responsibility: the instants an automation runs at in a
 * window, and storing and queueing one run. A time trigger runs at its schedule's occurrences; a
 * condition trigger is checked now and runs at most once a UTC day; a deadline event runs its lead
 * time before each open task's due day ends.
 * Public: triggerInstants, queueRun, RUN_ATTEMPTS.
 */
import type { AutomationTrigger } from "@/contracts/automations";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import type { Tx } from "@/server/platform/db/tx";
import { occurrencesBetween } from "@/server/platform/time/schedule";
import { conditionInstants } from "./conditions";
import { deadlineInstants } from "./deadlines";
import * as repository from "./repository";

export const RUN_ATTEMPTS = 3;

export async function triggerInstants(
  tx: Tx,
  input: { trigger: AutomationTrigger; timeZone: string; from: Date; to: Date },
): Promise<Date[]> {
  const { trigger, timeZone, from, to } = input;
  if (trigger.type === "condition") {
    return await conditionInstants(tx, { trigger, timeZone, now: from });
  }
  if (trigger.type === "event") return await deadlineInstants(tx, { trigger, timeZone, from, to });
  const { schedule } = trigger;
  return occurrencesBetween(schedule, { timeZone, from, to });
}

export /** Stores the run unless it exists and queues it to wake at its time; true when it was new. */
async function queueRun(
  tx: Tx,
  run: { userId: string; automationId: string; scheduledFor: Date },
): Promise<boolean> {
  const { userId, scheduledFor } = run;
  const runId = await repository.insertRun(tx, run);
  if (runId === null) {
    return false;
  }
  await enqueueWorkflow(tx, {
    userId,
    kind: "automation_run",
    subjectId: runId,
    input: { runId },
    maxAttempts: RUN_ATTEMPTS,
    delaySeconds: Math.max(0, Math.ceil((scheduledFor.getTime() - Date.now()) / 1000)),
  });
  return true;
}
