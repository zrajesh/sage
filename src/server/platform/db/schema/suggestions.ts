/**
 * Suggestions (PRO-1 to PRO-5, ADR-083). One row per owner, detector kind and subject (a task, a
 * project, a mail thread, a monitored topic): what Sage noticed, why, the evidence behind it and a
 * fingerprint of those facts. A dismissed suggestion stays dismissed while its fingerprint is the
 * same and opens again only when the facts change (PRO-5); one no longer detected is resolved.
 * Text taken from outside Sage (mail subjects, web page titles) is untrusted and shown as text only.
 * Muting keeps a subject quiet whatever its facts until the owner unmutes it (PRO-3).
 * One `suggestion_scans` row per owner and owner-local date is the subject of that day's scan work.
 */
import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./access";
import { tasks } from "./tasks";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";

export const SUGGESTION_KINDS = [
  "deadline_at_risk",
  "inactive_project",
  "unanswered_mail",
  "topic_changed",
] as const;
export const SUGGESTION_STATUSES = ["open", "accepted", "dismissed", "muted", "resolved"] as const;
/** Who accepted a suggestion: the owner, or Sage under the "act on low-risk items" level (PRO-4). */
export const SUGGESTION_ACTORS = ["owner", "sage"] as const;

export const suggestions = pgTable(
  "suggestions",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    /** What the suggestion is about, per kind: a task, project or thread id, or a topic. */
    subjectKey: text("subject_key").notNull(),
    title: text("title").notNull(),
    /** Why Sage suggests it, in a plain sentence built from stored facts (PRO-2). */
    reason: text("reason").notNull(),
    /** The evidence: labelled items with a link inside Sage, validated by the module when read. */
    evidence: jsonb("evidence").notNull(),
    /** How urgent the facts make it, 0 to 100; the ranking reads it (PRO-2). */
    weight: integer("weight").notNull().default(0),
    /** A fingerprint of the facts: a dismissed suggestion returns only when it changes (PRO-5). */
    factsHash: text("facts_hash").notNull(),
    status: text("status").notNull().default("open"),
    detectedAt: timestamp("detected_at", { withTimezone: true }).notNull(),
    /** When the status last changed. */
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    /** Who accepted it (PRO-4); null until accepted. */
    actedBy: text("acted_by"),
    /** The task that accepting created or changed (PRO-3); cleared if that task is deleted. */
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, kind, subjectKey, status }) => [
    unique("suggestions_owner_subject").on(userId, kind, subjectKey),
    index("suggestions_owner_status").on(userId, status),
    check("suggestions_kind_check", oneOf("kind", SUGGESTION_KINDS)),
    check("suggestions_status_check", oneOf("status", SUGGESTION_STATUSES)),
    check("suggestions_subject_check", sql`char_length(subject_key) between 1 and 500`),
    check("suggestions_hash_check", sql`facts_hash ~ '^[0-9a-f]{64}$'`),
    check("suggestions_weight_check", sql`weight between 0 and 100`),
    check("suggestions_actor_check", sql`acted_by is null or acted_by in ('owner', 'sage')`),
  ],
);

export const suggestionScans = pgTable(
  "suggestion_scans",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    /** The owner-local date the scan is for: one scan per owner and day. */
    scanDate: date("scan_date").notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  ({ userId, scanDate }) => [unique("suggestion_scans_owner_date").on(userId, scanDate)],
);
