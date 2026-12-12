/**
 * Background work records (WF-1 to WF-6, architecture 07 sections 1, 4 and 5). One row per piece of
 * background work: it is the outbox row (written in the same transaction as the change that causes
 * it), the dispatcher's lease, and the history that outlives the platform's own run data. A row holds
 * ids only, never personal content. Decisions: ADR-040, ADR-041.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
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

export const WORKFLOW_KINDS = [
  "memory_extraction",
  "document_indexing",
  "automation_run",
  "notification_delivery",
  "agent_run",
  "research_run",
  "briefing",
  "shopping_run",
  "price_check",
  "suggestion_scan",
  "evaluation_run",
  "conversation_summary",
] as const;
export const WORKFLOW_STATUSES = ["queued", "running", "succeeded", "dead", "cancelled"] as const;

export const workflowRecords = pgTable(
  "workflow_records",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    /** The record the work is about (a message, a document). One piece of work per kind and subject. */
    subjectId: uuid("subject_id").notNull(),
    /** Ids only, validated per kind by the handler. */
    input: jsonb("input").notNull().default({}),
    status: text("status").notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    /** While running: when the lease ends. A crashed worker's row is claimed again after it. */
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    /**
     * Set when the work is woken while an attempt is still running (an approval decided as the slice
     * finishes): an attempt that then ends as a wait is queued for now instead (ADR-055).
     */
    isWakeRequested: boolean("is_wake_requested").notNull().default(false),
    /** A stable error code, never a message (messages can carry personal content). */
    lastErrorCode: text("last_error_code"),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, kind, subjectId, status, nextAttemptAt, leaseUntil }) => [
    uniqueIndex("workflow_records_subject").on(userId, kind, subjectId),
    index("workflow_records_due").on(status, nextAttemptAt),
    index("workflow_records_lease").on(status, leaseUntil),
    index("workflow_records_owner_status").on(userId, status),
    check("workflow_records_kind_check", oneOf("kind", WORKFLOW_KINDS)),
    check("workflow_records_status_check", oneOf("status", WORKFLOW_STATUSES)),
    check("workflow_records_attempts_check", sql`attempts >= 0 and max_attempts between 1 and 20`),
    check("workflow_records_lease_check", sql`(status = 'running') = (lease_until is not null)`),
    check(
      "workflow_records_error_code_check",
      sql`last_error_code is null or last_error_code ~ '^[a-z_]{1,60}$'`,
    ),
  ],
);
