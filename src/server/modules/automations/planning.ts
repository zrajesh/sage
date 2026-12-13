/**
 * Run planning per trigger (AUT-1, ADR-113). Responsibility: the instants an automation runs at in a
 * window, and storing and queueing one run. A time trigger runs at its schedule's occurrences; a
 * condition trigger is checked now and runs at most once a UTC day; a deadline event runs its lead
 * time before each open task's due day ends; a meeting event runs its lead time before each meeting
 * the caller read from the calendar (none when it was not read, ADR-115); arrival events are queued
 * on arrival (arrivals.ts), not here.
 * Public: triggerInstants, queueRun, RUN_ATTEMPTS.
 */
import { isArrivalTrigger, type AutomationTrigger } from "@/contracts/automations";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import type { Tx } from "@/server/platform/db/tx";
import { occurrencesBetween } from "@/server/platform/time/schedule";
import { conditionInstants } from "./conditions";
import { deadlineInstants } from "./deadlines";
import { isMeetingTrigger, meetingInstants, type MeetingStarts } from "./meetings";
import * as repository from "./repository";

export const RUN_ATTEMPTS = 3;

export async function triggerInstants(
  tx: Tx,
  input: {
    trigger: AutomationTrigger;
    timeZone: string;
    from: Date;
    to: Date;
    meetings?: MeetingStarts | undefined;
  },
): Promise<Date[]> {
  const { trigger, timeZone, from, to, meetings = "unavailable" } = input;
  if (trigger.type === "condition") {
    return await conditionInstants(tx, { trigger, timeZone, now: from });
  }
  // Arrival events are queued when their item arrives, never planned ahead (ADR-116).
  if (isArrivalTrigger(trigger)) return [];
  if (isMeetingTrigger(trigger)) return meetingInstants({ trigger, starts: meetings, from, to });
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
