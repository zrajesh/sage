/**
 * Automation contracts shared by the API and the interface (AUT-1, AUT-2; design 04 section 15).
 * A time trigger runs at a wall-clock time in the owner's time zone. Decisions: ADR-042.
 */
import * as z from "zod/mini";
import { BRIEFING_KIND_VALUES, type BriefingKind } from "@/contracts/briefings";
import { MAX_TOPIC_LENGTH, RESEARCH_DEPTH_VALUES } from "@/contracts/research";
import { formatPrice } from "@/contracts/shopping-words";
import { wallTimeSchema } from "@/contracts/wall-time";
import { automationPermissionsSchema } from "@/contracts/automation-permissions";

export const SCHEDULE_FREQUENCY_VALUES = ["daily", "weekdays", "weekly"] as const;

/** 0 is Sunday, as in `Date.prototype.getDay`. */
export const weekdaySchema = z.int().check(z.gte(0), z.lte(6));

export { wallTimeSchema };

export const scheduleSchema = z.discriminatedUnion("frequency", [
  z.object({ frequency: z.literal("daily"), time: wallTimeSchema }),
  z.object({ frequency: z.literal("weekdays"), time: wallTimeSchema }),
  z.object({
    frequency: z.literal("weekly"),
    time: wallTimeSchema,
    days: z.array(weekdaySchema).check(z.minLength(1), z.maxLength(7)),
  }),
]);

export type Schedule = z.infer<typeof scheduleSchema>;

export const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const ALL_DAYS: readonly number[] = [0, 1, 2, 3, 4, 5, 6];
const WORKING_DAYS: readonly number[] = [1, 2, 3, 4, 5];

/** The weekdays (0 is Sunday) a schedule runs on. */
export function scheduleDays(schedule: Schedule): readonly number[] {
  if ("days" in schedule) {
    return schedule.days;
  }
  const { frequency } = schedule;
  return frequency === "weekdays" ? WORKING_DAYS : ALL_DAYS;
}

function listOf(words: readonly string[]): string {
  if (words.length <= 1) {
    return words.join("");
  }
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`;
}

/** "Every weekday at 08:00, your time zone" (design 04 section 15). */
export function describeSchedule(schedule: Schedule): string {
  const { time, frequency } = schedule;
  const suffix = `at ${time}, your time zone`;
  if (frequency === "weekdays") {
    return `Every weekday ${suffix}`;
  }
  // Monday first, as the editor lists them.
  const days = [...new Set(scheduleDays(schedule))].toSorted(
    (a, b) => ((a + 6) % 7) - ((b + 6) % 7),
  );
  if (days.length === ALL_DAYS.length) {
    return `Every day ${suffix}`;
  }
  return `Every ${listOf(days.map((day) => WEEKDAY_NAMES[day] ?? ""))} ${suffix}`;
}

/**
 * Conditions checked once a day by the reconciler (AUT-1, ADR-113): a project with no activity for
 * `days`, an open task past its due date, or three or more failed background runs in the last day.
 */
export const AUTOMATION_CONDITION_VALUES = [
  "project_inactive",
  "task_overdue",
  "repeated_failure",
] as const;
export type AutomationCondition = (typeof AUTOMATION_CONDITION_VALUES)[number];

export const INACTIVE_DAYS_DEFAULT = 14;

export const conditionTriggerSchema = z.object({
  type: z.literal("condition"),
  condition: z.enum(AUTOMATION_CONDITION_VALUES),
  /** Only for `project_inactive`. */
  days: z.optional(z.int().check(z.gte(1), z.lte(90))),
});

export type ConditionTrigger = z.infer<typeof conditionTriggerSchema>;

/** Conditions an automation can add in its "If" section (AUT-2, ADR-118); all must hold. */
export const MAX_AUTOMATION_CONDITIONS = 3;

export const automationConditionSchema = z.omit(conditionTriggerSchema, { type: true });

export type AutomationIfCondition = z.infer<typeof automationConditionSchema>;

export const automationConditionsSchema = z
  .array(automationConditionSchema)
  .check(z.maxLength(MAX_AUTOMATION_CONDITIONS));

/** An "If" condition in the owner's words: "a project has had no activity for 14 days". */
export function describeIfCondition(item: AutomationIfCondition): string {
  const { condition, days = INACTIVE_DAYS_DEFAULT } = item;
  if (condition === "project_inactive") {
    return `a project has had no activity for ${String(days)} day${days === 1 ? "" : "s"}`;
  }
  if (condition === "task_overdue") return "a task is overdue";
  return "background work failed 3 times in the last day";
}

/**
 * Events an automation can follow (AUT-1, ADR-113, ADR-114, ADR-115). `task_deadline` runs
 * `leadMinutes` before the end of an open task's due day; `upcoming_meeting` runs `leadMinutes`
 * before a meeting on the owner's calendar starts; `github_activity` runs when a chosen repository
 * reports a new pull request, issue or failed check, at most once an hour (no lead time, ADR-116);
 * `important_mail` runs when a message from a person arrives that waits for the owner's reply, at
 * most once an hour (no lead time, ADR-117).
 */
export const AUTOMATION_EVENT_VALUES = [
  "task_deadline",
  "upcoming_meeting",
  "github_activity",
  "important_mail",
] as const;
export type AutomationEvent = (typeof AUTOMATION_EVENT_VALUES)[number];

/** Events that start a run when their item arrives, with no lead time (ADR-116, ADR-117). */
export function isArrivalEvent(event: AutomationEvent): boolean {
  return event === "github_activity" || event === "important_mail";
}

/** Whether a trigger follows `event` (any trigger with no such event is false). */
export function followsEvent(trigger: AutomationTrigger, event: AutomationEvent): boolean {
  return "event" in trigger && trigger.event === event;
}

/** Whether a trigger starts runs on arrival rather than ahead of time (ADR-116). */
export function isArrivalTrigger(trigger: AutomationTrigger): boolean {
  return "event" in trigger && isArrivalEvent(trigger.event);
}

export const LEAD_MINUTES_DEFAULT = 60;
export const LEAD_MINUTES_MIN = 5;
export const LEAD_MINUTES_MAX = 1440;

export const eventTriggerSchema = z.object({
  type: z.literal("event"),
  event: z.enum(AUTOMATION_EVENT_VALUES),
  leadMinutes: z.optional(z.int().check(z.gte(LEAD_MINUTES_MIN), z.lte(LEAD_MINUTES_MAX))),
});

export type EventTrigger = z.infer<typeof eventTriggerSchema>;

/** When an automation runs (AUT-1, ADR-113). */
export const automationTriggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("schedule"), schedule: scheduleSchema }),
  conditionTriggerSchema,
  eventTriggerSchema,
]);

export type AutomationTrigger = z.infer<typeof automationTriggerSchema>;

function describeCondition(trigger: ConditionTrigger): string {
  const { condition, days = INACTIVE_DAYS_DEFAULT } = trigger;
  if (condition === "project_inactive") {
    return `When a project has had no activity for ${String(days)} day${days === 1 ? "" : "s"}, checked once a day`;
  }
  if (condition === "task_overdue") return "When a task is overdue, checked once a day";
  return "When background work fails 3 times in a day, checked once a day";
}

/** A lead time in words: "45 minutes", "2 hours", "1 hour 30 minutes". */
export function describeLead(minutes: number): string {
  const unit = (count: number, word: string) => `${String(count)} ${word}${count === 1 ? "" : "s"}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return unit(rest, "minute");
  return rest === 0 ? unit(hours, "hour") : `${unit(hours, "hour")} ${unit(rest, "minute")}`;
}

function describeEvent(trigger: EventTrigger): string {
  const { event, leadMinutes = LEAD_MINUTES_DEFAULT } = trigger;
  if (event === "github_activity") {
    return "When a chosen GitHub repository has a new pull request, issue or failed check, at most once an hour";
  }
  if (event === "important_mail") {
    return "When a message from a person arrives that waits for your reply, at most once an hour";
  }
  if (event === "upcoming_meeting") {
    return `${describeLead(leadMinutes)} before a meeting on your calendar starts`;
  }
  return `${describeLead(leadMinutes)} before an open task's due day ends`;
}

/** The schedule of a time trigger; undefined for any other trigger. */
export function scheduleOfTrigger(trigger: AutomationTrigger): Schedule | undefined {
  return "schedule" in trigger ? trigger.schedule : undefined;
}

/** The trigger in the owner's words, for the list and the editor. */
export function describeTrigger(trigger: AutomationTrigger): string {
  if (trigger.type === "condition") return describeCondition(trigger);
  if (trigger.type === "event") return describeEvent(trigger);
  const { schedule } = trigger;
  return describeSchedule(schedule);
}

/** A price watch reads at most this many store pages of one product on each run (SHOP-6). */
export const MAX_WATCHED_PAGES = 5;

const watchedName = z.string().check(z.trim(), z.minLength(1), z.maxLength(200));

/**
 * A price watch (SHOP-6, ADR-078): each run reads the product's store pages GET-only and tells the
 * owner when the lowest price is below the last one checked (at first, the price in the comparison).
 * It names the comparison it came from, so the report can show which products are watched.
 */
export const priceWatchActionSchema = z.object({
  type: z.literal("price_watch"),
  product: watchedName,
  pages: z
    .array(
      z.object({ url: z.url({ protocol: /^https$/ }).check(z.maxLength(2000)), name: watchedName }),
    )
    .check(z.minLength(1), z.maxLength(MAX_WATCHED_PAGES)),
  price: z.object({
    amount: z.number().check(z.positive(), z.lte(100_000_000)),
    currency: z.string().check(z.regex(/^[A-Z]{3}$/)),
  }),
  shoppingRunId: z.uuid(),
  productKey: z.string().check(z.minLength(1), z.maxLength(300)),
});

export type PriceWatchAction = z.infer<typeof priceWatchActionSchema>;

/**
 * What an automation does on each run. A research action is a weekly topic monitor (RSH-5,
 * ADR-069): each run starts a new research run whose report is filed in Knowledge. A briefing
 * action prepares the daily briefing or weekly review and tells the owner it is ready (BRF-1,
 * BRF-2, ADR-074). Notify actions join this union.
 */
export const automationActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("create_task"),
    title: z.string().check(z.trim(), z.minLength(1), z.maxLength(200)),
  }),
  z.object({
    type: z.literal("research"),
    topic: z.string().check(z.trim(), z.minLength(3), z.maxLength(MAX_TOPIC_LENGTH)),
    depth: z.enum(RESEARCH_DEPTH_VALUES),
    collectionId: z.optional(z.uuid()),
  }),
  z.object({ type: z.literal("briefing"), kind: z.enum(BRIEFING_KIND_VALUES) }),
  priceWatchActionSchema,
]);

export type AutomationAction = z.infer<typeof automationActionSchema>;

export const AUTOMATION_STATUS_VALUES = ["draft", "active", "paused"] as const;
export type AutomationStatus = (typeof AUTOMATION_STATUS_VALUES)[number];

export const AUTOMATION_RUN_STATUS_VALUES = [
  "scheduled",
  "running",
  "completed",
  "failed",
  "skipped",
] as const;
export type AutomationRunStatus = (typeof AUTOMATION_RUN_STATUS_VALUES)[number];

/** Failed runs in a row that pause an automation (AUT-5; design 04 section 15). */
export const AUTO_PAUSE_FAILURES = 3;

const automationNameSchema = z.string().check(z.trim(), z.minLength(1), z.maxLength(120));

export const createAutomationBodySchema = z.object({
  name: automationNameSchema,
  trigger: automationTriggerSchema,
  action: automationActionSchema,
  conditions: z.optional(automationConditionsSchema),
  /** Granted permissions (ADR-119); left out on create means none, on edit keeps them. */
  permissions: z.optional(automationPermissionsSchema),
});

export type CreateAutomationBody = z.infer<typeof createAutomationBodySchema>;

export const updateAutomationBodySchema = z
  .partial(createAutomationBodySchema)
  .check(z.refine((body) => Object.keys(body).length > 0, { error: "Nothing to change." }));

export type UpdateAutomationBody = z.infer<typeof updateAutomationBodySchema>;

export const automationStatusBodySchema = z.object({ status: z.enum(["active", "paused"]) });

/** Expected cost of an automation before it is activated (AUT-6). */
export const automationEstimateSchema = z.object({
  runsPerMonth: z.int(),
  /** Background work events a month: each run is one step of three events (architecture 07). */
  workflowEventsPerMonth: z.int(),
  modelTokensPerRun: z.int(),
});

export type AutomationEstimate = z.infer<typeof automationEstimateSchema>;

const statusSchema = z.enum(AUTOMATION_STATUS_VALUES);
const runStatusSchema = z.enum(AUTOMATION_RUN_STATUS_VALUES);

export const automationSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  status: statusSchema,
  pausedReason: z.nullable(z.string()),
  schedulePreview: z.string(),
  actionPreview: z.string(),
  nextRunAt: z.nullable(z.string()),
  lastRun: z.nullable(z.object({ status: runStatusSchema, at: z.string() })),
});

export type AutomationSummary = z.infer<typeof automationSummarySchema>;

export const automationListSchema = z.object({ items: z.array(automationSummarySchema) });

export const automationDetailSchema = z.extend(automationSummarySchema, {
  trigger: automationTriggerSchema,
  action: automationActionSchema,
  conditions: automationConditionsSchema,
  /** What the trigger and action need, and what the owner granted (ADR-119). */
  requiredPermissions: automationPermissionsSchema,
  permissions: automationPermissionsSchema,
  nextRuns: z.array(z.string()),
  consecutiveFailures: z.int(),
  estimate: automationEstimateSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type AutomationDetail = z.infer<typeof automationDetailSchema>;

export const automationRunItemSchema = z.object({
  id: z.string(),
  reason: z.enum(["schedule", "test", "manual"]),
  status: runStatusSchema,
  outcomeCode: z.nullable(z.string()),
  scheduledFor: z.string(),
  finishedAt: z.nullable(z.string()),
  /** The task an action made, when it made one. */
  resultId: z.nullable(z.string()),
});

export type AutomationRunItem = z.infer<typeof automationRunItemSchema>;

export const automationRunListSchema = z.object({ items: z.array(automationRunItemSchema) });

export const testRunResultSchema = z.object({ runId: z.string(), preview: z.string() });

/** A run the owner started (Run now, Retry): its id and where it got to before the answer. */
export const runNowResultSchema = z.object({ runId: z.string(), status: runStatusSchema });

export type RunNowResult = z.infer<typeof runNowResultSchema>;

function describeBriefing({ kind }: { kind: BriefingKind }): string {
  return kind === "daily"
    ? "Prepares your daily briefing on Home and tells you it is ready."
    : "Prepares your weekly review on Home and tells you it is ready.";
}

/** What an action does, in the owner's words ("Creates the task “Weekly review”."). */
export function describeAction(action: AutomationAction): string {
  if (action.type === "research") {
    const { topic, depth } = action;
    return `Researches “${topic}” (${depth}) and files the report in Knowledge.`;
  }
  if (action.type === "briefing") {
    return describeBriefing(action);
  }
  if (action.type === "price_watch") {
    const { product, price } = action;
    return `Checks the price of “${product}” and tells you when it drops (it was ${formatPrice(price)}).`;
  }
  const { title } = action;
  return `Creates the task “${title}”.`;
}
