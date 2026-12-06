/**
 * Research reports (RSH-1 to RSH-6, ADR-065). One row per research run: the owner's topic and
 * depth, the run's status, and the pipeline's JSON state as its checkpoint (validated by the
 * research module when read). A finished report is saved to Knowledge as a document; the row keeps
 * a link to it. A weekly monitor starts a new run of the same topic from the automation schedule.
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
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./access";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";
import { documents, knowledgeCollections } from "./knowledge";

export const RESEARCH_STATUSES = [
  "queued",
  "running",
  "awaiting_quota",
  "done",
  "failed",
  "cancelled",
] as const;
const DEPTHS = ["quick", "standard", "deep"] as const;

export const researchReports = pgTable(
  "research_reports",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    topic: text("topic").notNull(),
    depth: text("depth").notNull(),
    status: text("status").notNull().default("queued"),
    /** The pipeline state (ADR-065): the checkpoint a later attempt resumes from. */
    state: jsonb("state").notNull(),
    /** Fences checkpoint writes: a worker that lost its lease cannot overwrite a newer state. */
    checkpointSeq: integer("checkpoint_seq").notNull().default(0),
    estimatedTokens: integer("estimated_tokens").notNull(),
    /** While awaiting quota: when the run resumes (shown to the owner). */
    resumeAt: timestamp("resume_at", { withTimezone: true }),
    failureCode: text("failure_code"),
    collectionId: uuid("collection_id").references(() => knowledgeCollections.id, {
      onDelete: "set null",
    }),
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
    monitorWeekly: boolean("monitor_weekly").notNull().default(false),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, createdAt: created, collectionId, documentId }) => [
    index("research_reports_user_created").on(userId, created),
    // Deleting a document or collection sets these to null: indexed so that stays a lookup.
    index("research_reports_collection").on(collectionId),
    index("research_reports_document").on(documentId),
    check("research_reports_status_check", oneOf("status", RESEARCH_STATUSES)),
    check("research_reports_depth_check", oneOf("depth", DEPTHS)),
    check("research_reports_topic_check", sql`char_length(topic) between 3 and 500`),
    check(
      "research_reports_failure_check",
      sql`failure_code is null or failure_code ~ '^[a-z_]{1,60}$'`,
    ),
    check("research_reports_tokens_check", sql`estimated_tokens > 0`),
  ],
);
