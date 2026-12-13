/**
 * Automations (AUT-1 to AUT-6; architecture 03 and 07 section 2). A definition holds the trigger and
 * the action as validated JSON; a run is one occurrence, unique per automation and scheduled instant,
 * so planning the same day twice adds nothing. Runs hold ids and codes only, never personal content.
 * Decisions: ADR-042, ADR-043.
 */
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./access";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";

export const AUTOMATION_STATUSES = ["draft", "active", "paused"] as const;
export const AUTOMATION_RUN_STATUSES = [
  "scheduled",
  "running",
  "completed",
  "failed",
  "skipped",
] as const;
export const AUTOMATION_RUN_REASONS = ["schedule", "test", "manual"] as const;

export const automationDefinitions = pgTable(
  "automation_definitions",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    status: text("status").notNull().default("draft"),
    /** `automationTriggerSchema` (src/contracts/automations.ts). */
    trigger: jsonb("trigger").notNull(),
    /** `automationActionSchema` (src/contracts/automations.ts). */
    action: jsonb("action").notNull(),
    /** `automationConditionsSchema`: the "If" section, all must hold when a run wakes (AUT-2). */
    conditions: jsonb("conditions")
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** `automationPermissionsSchema`: what the owner granted this automation (AUT-2, ADR-119). */
    permissions: jsonb("permissions")
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Failed runs in a row; reaching the limit pauses the automation (AUT-5). */
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    /** Why it was paused by Sage rather than the owner ("repeated_failures"), else null. */
    pausedReason: text("paused_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, status }) => [
    index("automation_definitions_owner_status").on(userId, status),
    index("automation_definitions_active").on(status),
    check("automation_definitions_status_check", oneOf("status", AUTOMATION_STATUSES)),
    check("automation_definitions_name_check", sql`char_length(name) between 1 and 120`),
    check("automation_definitions_failures_check", sql`consecutive_failures >= 0`),
    check(
      "automation_definitions_conditions_check",
      sql`case when jsonb_typeof(conditions) = 'array' then jsonb_array_length(conditions) <= 3 else false end`,
    ),
    check(
      "automation_definitions_permissions_check",
      sql`case when jsonb_typeof(permissions) = 'array' then jsonb_array_length(permissions) <= 6 else false end`,
    ),
  ],
);

export const automationRuns = pgTable(
  "automation_runs",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    automationId: uuid("automation_id")
      .notNull()
      .references(() => automationDefinitions.id, { onDelete: "cascade" }),
    reason: text("reason").notNull().default("schedule"),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("scheduled"),
    /** A stable code: why it was skipped or failed. */
    outcomeCode: text("outcome_code"),
    /** What the action made (a task id), when it made something. */
    resultId: uuid("result_id"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ automationId, scheduledFor, userId, status }) => [
    uniqueIndex("automation_runs_occurrence").on(automationId, scheduledFor),
    index("automation_runs_owner_status").on(userId, status),
    check("automation_runs_status_check", oneOf("status", AUTOMATION_RUN_STATUSES)),
    check("automation_runs_reason_check", oneOf("reason", AUTOMATION_RUN_REASONS)),
    check(
      "automation_runs_outcome_code_check",
      sql`outcome_code is null or outcome_code ~ '^[a-z_]{1,60}$'`,
    ),
  ],
);
