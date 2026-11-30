/**
 * Automation contracts shared by the API and the interface (AUT-1, AUT-2; design 04 section 15).
 * A time trigger runs at a wall-clock time in the owner's time zone. Decisions: ADR-042.
 */
import { z } from "zod";

export const SCHEDULE_FREQUENCY_VALUES = ["daily", "weekdays", "weekly"] as const;

/** 0 is Sunday, as in `Date.prototype.getDay`. */
export const weekdaySchema = z.number().int().min(0).max(6);

/** A wall-clock time, 24-hour "HH:MM". */
export const wallTimeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

export const scheduleSchema = z.discriminatedUnion("frequency", [
  z.object({ frequency: z.literal("daily"), time: wallTimeSchema }),
  z.object({ frequency: z.literal("weekdays"), time: wallTimeSchema }),
  z.object({
    frequency: z.literal("weekly"),
    time: wallTimeSchema,
    days: z.array(weekdaySchema).min(1).max(7),
  }),
]);

export type Schedule = z.infer<typeof scheduleSchema>;

/** When an automation runs. Event and condition triggers join this union (AUT-1). */
export const automationTriggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("schedule"), schedule: scheduleSchema }),
]);

export type AutomationTrigger = z.infer<typeof automationTriggerSchema>;

/** What an automation does on each run. Agent, briefing and notify actions join this union. */
export const automationActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("create_task"), title: z.string().trim().min(1).max(200) }),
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

const automationNameSchema = z.string().trim().min(1).max(120);

export const createAutomationBodySchema = z.object({
  name: automationNameSchema,
  trigger: automationTriggerSchema,
  action: automationActionSchema,
});

export type CreateAutomationBody = z.infer<typeof createAutomationBodySchema>;

export const updateAutomationBodySchema = createAutomationBodySchema
  .partial()
  .refine((body) => Object.keys(body).length > 0, { error: "Nothing to change." });

export type UpdateAutomationBody = z.infer<typeof updateAutomationBodySchema>;

export const automationStatusBodySchema = z.object({ status: z.enum(["active", "paused"]) });

/** Expected cost of an automation before it is activated (AUT-6). */
export const automationEstimateSchema = z.object({
  runsPerMonth: z.number().int(),
  /** Background work events a month: each run is one step of three events (architecture 07). */
  workflowEventsPerMonth: z.number().int(),
  modelTokensPerRun: z.number().int(),
});

export type AutomationEstimate = z.infer<typeof automationEstimateSchema>;

const statusSchema = z.enum(AUTOMATION_STATUS_VALUES);
const runStatusSchema = z.enum(AUTOMATION_RUN_STATUS_VALUES);

export const automationSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  status: statusSchema,
  pausedReason: z.string().nullable(),
  schedulePreview: z.string(),
  actionPreview: z.string(),
  nextRunAt: z.string().nullable(),
  lastRun: z.object({ status: runStatusSchema, at: z.string() }).nullable(),
});

export type AutomationSummary = z.infer<typeof automationSummarySchema>;

export const automationListSchema = z.object({ items: z.array(automationSummarySchema) });

export const automationDetailSchema = automationSummarySchema.extend({
  trigger: automationTriggerSchema,
  action: automationActionSchema,
  nextRuns: z.array(z.string()),
  consecutiveFailures: z.number().int(),
  estimate: automationEstimateSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type AutomationDetail = z.infer<typeof automationDetailSchema>;

export const automationRunItemSchema = z.object({
  id: z.string(),
  reason: z.enum(["schedule", "test"]),
  status: runStatusSchema,
  outcomeCode: z.string().nullable(),
  scheduledFor: z.string(),
  finishedAt: z.string().nullable(),
  /** The task an action made, when it made one. */
  resultId: z.string().nullable(),
});

export type AutomationRunItem = z.infer<typeof automationRunItemSchema>;

export const automationRunListSchema = z.object({ items: z.array(automationRunItemSchema) });

export const testRunResultSchema = z.object({ runId: z.string(), preview: z.string() });

/** What an action does, in the owner's words ("Creates the task “Weekly review”."). */
export function describeAction(action: AutomationAction): string {
  return `Creates the task “${action.title}”.`;
}
