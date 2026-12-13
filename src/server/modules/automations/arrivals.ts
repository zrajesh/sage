/**
 * Arrival event triggers (AUT-1, ADR-113, ADR-116). Responsibility: start the owner's automations
 * that follow an event when a new item arrives (a GitHub webhook event), at most one run per
 * automation an hour, and estimate how often that happens. The run is keyed by the start of the
 * arrival's hour, so more arrivals in that hour add nothing; that instant has passed, so the run
 * starts at once. The item itself never reaches the action: the run knows only that something came.
 * Public: queueArrivalRuns, arrivalRunsPerMonth, ARRIVAL_RUNS_CAP.
 */
import {
  automationTriggerSchema,
  followsEvent,
  type AutomationEvent,
} from "@/contracts/automations";
import type { Tx } from "@/server/platform/db/tx";
import { queueRun } from "./planning";
import * as repository from "./repository";

const HOUR_MS = 3_600_000;
const MONTH_MS = 30 * 24 * HOUR_MS;

/** One an hour for 30 days. */
export const ARRIVAL_RUNS_CAP = 720;

/** Queues a run for each active automation following `event`; returns how many were new. */
export async function queueArrivalRuns(
  tx: Tx,
  input: { userId: string; event: AutomationEvent; at: Date },
): Promise<number> {
  const { userId, event, at } = input;
  const scheduledFor = new Date(Math.floor(at.getTime() / HOUR_MS) * HOUR_MS);
  let added = 0;
  for (const { id: automationId, trigger } of await repository.listActive(tx)) {
    const { success, data } = automationTriggerSchema.safeParse(trigger);
    if (!success || !followsEvent(data, event)) continue;
    if (await queueRun(tx, { userId, automationId, scheduledFor })) added += 1;
  }
  return added;
}

/** The estimate: the hours with a GitHub event in the last 30 days, at most one an hour. */
export async function arrivalRunsPerMonth(tx: Tx, now: Date): Promise<number> {
  const hours = await repository.countWebhookHoursSince(tx, new Date(now.getTime() - MONTH_MS));
  return Math.min(hours, ARRIVAL_RUNS_CAP);
}
