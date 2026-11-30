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
