/**
 * Arrival event triggers (AUT-1, ADR-113, ADR-116). Responsibility: start the owner's automations
 * that follow an event when a new item arrives (a GitHub webhook event), at most one run per
 * automation an hour, and estimate how often that happens. The run is keyed by the start of the
 * arrival's hour, so more arrivals in that hour add nothing; that instant has passed, so the run
 * starts at once. The item itself never reaches the action: the run knows only that something came.
 * Important mail is read by the reconciler and queued the same way, for mail that arrived after the
 * automation was last changed or switched on (ADR-117).
 * Public: queueArrivalRuns, queueMailRuns, arrivalRunsPerMonth, ARRIVAL_RUNS_CAP.
 */
import {
  automationTriggerSchema,
  followsEvent,
  type AutomationEvent,
} from "@/contracts/automations";
import type { Tx } from "@/server/platform/db/tx";
import { isMailTrigger, newArrivals } from "./mail-arrivals";
import { queueRun } from "./planning";
import * as repository from "./repository";
import * as signals from "./signals";

const HOUR_MS = 3_600_000;

const hourOf = (at: Date) => new Date(Math.floor(at.getTime() / HOUR_MS) * HOUR_MS);
const MONTH_MS = 30 * 24 * HOUR_MS;

/** One an hour for 30 days. */
export const ARRIVAL_RUNS_CAP = 720;

/** Queues a run for each active automation following `event`; returns how many were new. */
export async function queueArrivalRuns(
  tx: Tx,
  input: { userId: string; event: AutomationEvent; at: Date },
): Promise<number> {
  const { userId, event, at } = input;
  const scheduledFor = hourOf(at);
  let added = 0;
  for (const { id: automationId, trigger } of await repository.listActive(tx)) {
    const { success, data } = automationTriggerSchema.safeParse(trigger);
    if (!success || !followsEvent(data, event)) continue;
    if (await queueRun(tx, { userId, automationId, scheduledFor })) added += 1;
  }
  return added;
}

/**
 * Queues one run per hour with important mail for each active automation following it, counting
 * only mail that arrived after the automation was last changed or switched on; returns how many
 * were new. Repeating it with the same mail adds nothing.
 */
export async function queueMailRuns(
  tx: Tx,
  input: { userId: string; arrivals: readonly Date[] },
): Promise<number> {
  const { userId, arrivals } = input;
  let added = 0;
  for (const { id: automationId, trigger, updated_at: since } of await repository.listActive(tx)) {
    const { success, data } = automationTriggerSchema.safeParse(trigger);
    if (!success || !isMailTrigger(data)) continue;
    const hours = new Set(newArrivals(arrivals, since).map((at) => hourOf(at).getTime()));
    for (const hour of hours) {
      if (await queueRun(tx, { userId, automationId, scheduledFor: new Date(hour) })) added += 1;
    }
  }
  return added;
}

/** The estimate: the hours with a GitHub event in the last 30 days, at most one an hour. */
export async function arrivalRunsPerMonth(tx: Tx, now: Date): Promise<number> {
  const hours = await signals.countWebhookHoursSince(tx, new Date(now.getTime() - MONTH_MS));
  return Math.min(hours, ARRIVAL_RUNS_CAP);
}
