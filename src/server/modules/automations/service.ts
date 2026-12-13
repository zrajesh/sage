/**
 * Automations service (AUT-1, AUT-4; architecture 07 section 2; ADR-042, ADR-043).
 * Responsibility: plan scheduled runs and carry one run out. The daily reconciler plans every active
 * automation's runs for the next day and a bit; each run is stored once per automation and instant and
 * queued as background work that waits until its time. On waking, a run checks it is still wanted
 * (the automation is active and its schedule still has this instant), then its action and the run's
 * completion commit together, so a retried run never acts twice. A failed action is recorded on the
 * run, and the third failure in a row pauses the automation (AUT-5).
 * Public: planOwner, queueManualRun, runOccurrence, endHandedOffRun, createResearchMonitor, nextBriefingAt,
 * watchPrice, listPriceWatches, priceWatchOfRun, type ActionRunner, PLANNING_HORIZON_HOURS.
 * Run instants per trigger come from planning.ts (ADR-113); the daily reconciler is reconcile.ts.
 */
import {
  AUTO_PAUSE_FAILURES,
  automationActionSchema,
  automationTriggerSchema,
  isArrivalTrigger,
  priceWatchActionSchema,
  scheduleOfTrigger,
  type AutomationAction,
  type PriceWatchAction,
} from "@/contracts/automations";
import { ownerTimeZone } from "@/server/modules/access/service";
import { notify } from "@/server/modules/notifications/service";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import type { Tx } from "@/server/platform/db/tx";
import { log } from "@/server/platform/http/logger";
import { unmetConditionReason } from "./conditions";
import { deadlineStillDue } from "./deadlines";
import { isMeetingTrigger, meetingStillStarts, type MeetingStarts } from "./meetings";
import { queueRun, RUN_ATTEMPTS, triggerInstants } from "./planning";
import * as repository from "./repository";
import { isTimeZone, occurrencesBetween, weeklySlotAt } from "@/server/platform/time/schedule";

/** A day plus the cron's hour of imprecision and a margin, so no occurrence falls between two plans. */
export const PLANNING_HORIZON_HOURS = 26;
const HOUR_MS = 3_600_000;
const MANUAL_TAKEOVER_SECONDS = 60;

function zoneOrUtc(timeZone: string): string {
  return isTimeZone(timeZone) ? timeZone : "UTC";
}

/**
 * Plans the owner's active automations from `from` for the horizon. Repeating it plans nothing new.
 * Meeting triggers plan only from `meetings`, read by the caller outside the transaction (ADR-115).
 * Returns how many runs were added.
 */
export async function planOwner(
  tx: Tx,
  plan: { userId: string; from: Date; hours?: number; meetings?: MeetingStarts },
): Promise<number> {
  const { userId, from, hours = PLANNING_HORIZON_HOURS, meetings } = plan;
  const timeZone = zoneOrUtc(await ownerTimeZone(tx));
  const to = new Date(from.getTime() + hours * HOUR_MS);
  let added = 0;
  for (const { id: automationId, trigger } of await repository.listActive(tx)) {
    const { success, data } = automationTriggerSchema.safeParse(trigger);
    if (!success) {
      continue;
    }
    const window = { trigger: data, timeZone, from, to, meetings };
    for (const scheduledFor of await triggerInstants(tx, window)) {
      if (await queueRun(tx, { userId, automationId, scheduledFor })) added += 1;
    }
  }
  return added;
}

/**
 * Queues a run the owner asked for now (Run now, Retry). The work is delayed a minute so the
 * dispatcher only takes it over when the asking request stopped before running it.
 */
export async function queueManualRun(
  tx: Tx,
  run: { userId: string; automationId: string },
): Promise<string> {
  const { userId } = run;
  const runId = await repository.insertManualRun(tx, run);
  await enqueueWorkflow(tx, {
    userId,
    kind: "automation_run",
    subjectId: runId,
    input: { runId },
    maxAttempts: RUN_ATTEMPTS,
    delaySeconds: MANUAL_TAKEOVER_SECONDS,
  });
  return runId;
}

const MAX_NAME_LENGTH = 120;

/**
 * A weekly topic monitor for research the owner asked to repeat (RSH-5, ADR-069): an active
 * automation named "Watch: topic" that runs at this weekday and minute in the owner's time zone,
 * so the first repeat is a week from now. Returns the automation's id.
 */
export async function createResearchMonitor(
  tx: Tx,
  input: { userId: string; action: Extract<AutomationAction, { type: "research" }>; now: Date },
): Promise<string> {
  const { userId, action, now } = input;
  const { topic } = action;
  const { day, time } = weeklySlotAt(now, zoneOrUtc(await ownerTimeZone(tx)));
  const name = `Watch: ${topic}`;
  const id = await repository.insertDefinition(tx, {
    userId,
    name: name.length > MAX_NAME_LENGTH ? `${name.slice(0, MAX_NAME_LENGTH - 1)}…` : name,
    trigger: { type: "schedule", schedule: { frequency: "weekly", time, days: [day] } },
    action,
  });
  await repository.setDefinitionStatus(tx, id, "active");
  await planOwner(tx, { userId, from: now });
  return id;
}

/** Topics of the owner's active research monitors (RSH-5), for the topic detector (PRO-1). */
export async function monitoredTopics(tx: Tx): Promise<string[]> {
  const rows = await repository.listActive(tx);
  return rows.flatMap(({ action }) => {
    const { success, data } = automationActionSchema.safeParse(action);
    if (!success || data.type !== "research") return [];
    const { topic } = data;
    return [topic];
  });
}

export type PriceWatch = { automationId: string; productKey: string; isActive: boolean };

function priceWatchOf(row: {
  id: string;
  status: string;
  action: unknown;
}): PriceWatch | undefined {
  const { id, status, action } = row;
  const { success, data } = automationActionSchema.safeParse(action);
  if (!success || data.type !== "price_watch") return undefined;
  const { productKey } = data;
  return { automationId: id, productKey, isActive: status === "active" };
}

/** The price watches made from one shopping comparison, whatever their status (ADR-078). */
export async function listPriceWatches(tx: Tx, shoppingRunId: string): Promise<PriceWatch[]> {
  const rows = await repository.listPriceWatches(tx, shoppingRunId);
  return rows.map(priceWatchOf).filter((watch) => watch !== undefined);
}

/**
 * Watches a product's price from a comparison (SHOP-6, ADR-078): an active automation named
 * "Price: product" that runs daily at this minute in the owner's time zone. Watching the same
 * product of the same comparison again returns the existing automation, whatever its status.
 */
export async function watchPrice(
  tx: Tx,
  input: { userId: string; action: PriceWatchAction; now: Date },
): Promise<string> {
  const { userId, now } = input;
  // A stored action that fails its contract would break every automation read (B1): refuse it here.
  const action = priceWatchActionSchema.parse(input.action);
  const { product, shoppingRunId, productKey } = action;
  await repository.lockPriceWatch(tx, { shoppingRunId, productKey });
  const existing = (await listPriceWatches(tx, shoppingRunId)).find(
    (watch) => watch.productKey === productKey,
  );
  if (existing !== undefined) return existing.automationId;
  const { time } = weeklySlotAt(now, zoneOrUtc(await ownerTimeZone(tx)));
  const name = `Price: ${product}`;
  const id = await repository.insertDefinition(tx, {
    userId,
    name: name.length > MAX_NAME_LENGTH ? `${name.slice(0, MAX_NAME_LENGTH - 1)}…` : name,
    trigger: { type: "schedule", schedule: { frequency: "daily", time } },
    action,
  });
  await repository.setDefinitionStatus(tx, id, "active");
  await planOwner(tx, { userId, from: now });
  return id;
}

/** The price watch a run carries out, or undefined when the run is gone or watches no price. */
export async function priceWatchOfRun(
  tx: Tx,
  runId: string,
): Promise<{ automationId: string; action: PriceWatchAction } | undefined> {
  const row = await repository.findRunAction(tx, runId);
  if (row === undefined) return undefined;
  const { automation_id: automationId, action } = row;
  const { success, data } = automationActionSchema.safeParse(action);
  return success && data.type === "price_watch" ? { automationId, action: data } : undefined;
}

/** Every schedule repeats at least weekly, so a week and a day holds the next occurrence. */
const NEXT_RUN_WINDOW_MS = 8 * 24 * HOUR_MS;

/** The schedule of an automation that sends this kind of briefing; undefined for any other. */
function briefingSchedule(row: { trigger: unknown; action: unknown }, kind: string) {
  const { trigger: rawTrigger, action: rawAction } = row;
  const parsedAction = automationActionSchema.safeParse(rawAction);
  const { success: isTrigger, data: trigger } = automationTriggerSchema.safeParse(rawTrigger);
  if (!parsedAction.success || !isTrigger) return undefined;
  const { data: action } = parsedAction;
  if (action.type !== "briefing") return undefined;
  const { kind: sends } = action;
  return sends === kind ? scheduleOfTrigger(trigger) : undefined;
}

/**
 * When the owner's next scheduled briefing of a kind is due (design 04 section 3, the empty card),
 * from the schedules of their active "Send briefing" automations; null when none is set up.
 */
export async function nextBriefingAt(
  tx: Tx,
  input: { kind: "daily" | "weekly"; now: Date },
): Promise<Date | null> {
  const { kind, now } = input;
  const timeZone = zoneOrUtc(await ownerTimeZone(tx));
  const window = { timeZone, from: now, to: new Date(now.getTime() + NEXT_RUN_WINDOW_MS) };
  let next: Date | null = null;
  for (const { trigger, action } of await repository.listActive(tx)) {
    const schedule = briefingSchedule({ trigger, action }, kind);
    const [first] = schedule === undefined ? [] : occurrencesBetween(schedule, window);
    if (first !== undefined && (next === null || first < next)) next = first;
  }
  return next;
}

/** Carries out an action in the run's transaction; returns the id of what it made, if anything. */
export type ActionRunner = (
  tx: Tx,
  job: { userId: string; runId: string; action: AutomationAction },
) => Promise<string | null>;

export type OccurrenceResult = "completed" | "skipped" | "failed" | "already_finished" | "missing";

/** Why a scheduled run is no longer wanted (its "If" conditions included), or null when it still is. */
async function staleReason(
  tx: Tx,
  run: repository.RunWithAutomation,
  meetings: MeetingStarts,
): Promise<string | null> {
  const { automation_status: automationStatus, trigger, scheduled_for: at } = run;
  if (automationStatus !== "active") {
    return "automation_not_active";
  }
  const timeZone = zoneOrUtc(await ownerTimeZone(tx));
  const { conditions } = run;
  const unmet = await unmetConditionReason(tx, { conditions, timeZone, now: new Date() });
  if (unmet !== null) return unmet;
  const { success, data } = automationTriggerSchema.safeParse(trigger);
  if (!success) {
    return "schedule_changed";
  }
  // A condition was checked when its run was stored; it is not checked again (ADR-113).
  if (data.type === "condition") return null;
  // An arrival was real when its run was queued; nothing is read again (ADR-116).
  if (isArrivalTrigger(data)) return null;
  if (isMeetingTrigger(data)) {
    if (meetings === "unavailable") return "calendar_unavailable";
    return meetingStillStarts({ trigger: data, starts: meetings, at }) ? null : "meeting_changed";
  }
  if (data.type === "event") {
    const isDue = await deadlineStillDue(tx, { trigger: data, timeZone, at });
    return isDue ? null : "deadline_changed";
  }
  const { schedule } = data;
  const stillPlanned = occurrencesBetween(schedule, {
    timeZone,
    from: at,
    to: new Date(at.getTime() + 1),
  });
  return stillPlanned.length === 1 ? null : "schedule_changed";
}

/** Tells the owner Sage paused an automation (AUT-5, NTF-4); the same pause notifies once a day. */
async function notifyPaused(
  tx: Tx,
  input: { userId: string; automationId: string },
): Promise<void> {
  const { userId, automationId } = input;
  const name = (await repository.findDefinition(tx, automationId))?.name ?? "An automation";
  await notify(tx, {
    userId,
    type: "automation_paused",
    priority: "high",
    title: `"${name}" was paused`,
    reason: `It failed ${AUTO_PAUSE_FAILURES} times in a row. Open it to see why, then resume it.`,
    link: `/automations/${automationId}`,
    dedupeKey: `automation_paused:${automationId}`,
  });
}

/**
 * Carries out one run in the owner's transaction. A run that is no longer wanted is skipped; a run
 * already finished is left alone. A meeting run checks its meeting against `meetings`, read by the
 * caller before the transaction (runMeetingStarts in meeting-runs.ts); without them it is skipped. A failing action is not retried: it is undone, the run is recorded
 * as failed (counting towards the auto-pause), and "failed" is returned. Only a failure outside the
 * action (the database) throws, so the work is retried.
 */
export async function runOccurrence(
  tx: Tx,
  job: { userId: string; runId: string; runAction: ActionRunner; meetings?: MeetingStarts },
): Promise<OccurrenceResult> {
  const { userId, runId, runAction, meetings = "unavailable" } = job;
  const run = await repository.lockRun(tx, runId);
  if (run === undefined) {
    return "missing";
  }
  const { status, reason, action, automation_id: automationId } = run;
  if (status !== "scheduled") {
    return "already_finished";
  }
  // The owner's own runs (Run now, Retry) act at once; only planned runs check the "If" section.
  const staleCode = reason === "schedule" ? await staleReason(tx, run, meetings) : null;
  const { success, data } = automationActionSchema.safeParse(action);
  if (staleCode !== null || !success) {
    const outcomeCode = staleCode ?? "invalid_action";
    await repository.finishRun(tx, runId, { status: "skipped", outcomeCode, resultId: null });
    return "skipped";
  }
  let resultId: string | null;
  try {
    // A savepoint undoes a failed action alone, so the failure itself can still be recorded.
    resultId = await tx.savepoint((sp) => runAction(sp, { userId, runId, action: data }));
  } catch (error: unknown) {
    await repository.finishRun(tx, runId, {
      status: "failed",
      outcomeCode: "action_failed",
      resultId: null,
    });
    const isPaused = await repository.recordFailure(tx, {
      id: automationId,
      limit: AUTO_PAUSE_FAILURES,
    });
    log("warn", "automation.run_failed", {
      runId,
      isPaused,
      causeName: error instanceof Error ? error.name : typeof error,
    });
    if (isPaused) {
      await notifyPaused(tx, { userId, automationId });
    }
    return "failed";
  }
  await repository.finishRun(tx, runId, { status: "completed", outcomeCode: null, resultId });
  // Work handed off to its own workflow reports its own outcome (endHandedOffRun), so only a run
  // that finished its action here ends a run of failures.
  if (!HANDED_OFF_ACTIONS.has(data.type)) {
    await repository.clearFailures(tx, automationId);
  }
  return "completed";
}

/** Actions whose run only queues their work, which then reports how it ended (B4, AUT-5). */
const HANDED_OFF_ACTIONS: ReadonlySet<AutomationAction["type"]> = new Set([
  "briefing",
  "price_watch",
]);

/**
 * Records how the handed-off work of a run ended (AUT-5, B4): success ends the automation's run of
 * failures; a failure marks the run failed and counts towards the auto-pause, once per run, and
 * tells the owner when it paused the automation.
 */
export async function endHandedOffRun(
  tx: Tx,
  outcome: { userId: string; runId: string; isSuccess: boolean },
): Promise<void> {
  const { userId, runId, isSuccess } = outcome;
  if (isSuccess) {
    const run = await repository.findRunAction(tx, runId);
    if (run !== undefined) await repository.clearFailures(tx, run.automation_id);
    return;
  }
  const automationId = await repository.failHandedOffRun(tx, runId);
  if (automationId === undefined) return;
  const isPaused = await repository.recordFailure(tx, {
    id: automationId,
    limit: AUTO_PAUSE_FAILURES,
  });
  log("warn", "automation.work_failed", { runId, isPaused });
  if (isPaused) {
    await notifyPaused(tx, { userId, automationId });
  }
}
