/**
 * Shopping runs (SHOP-1 to SHOP-8, ADR-076). One row per shopping research run: the owner's request,
 * the run's status, and the pipeline's JSON state as its checkpoint (validated by the shopping module
 * when read), fenced like research reports (ADR-065). A finished comparison is filed in Knowledge as
 * a document; the row keeps a link to it. A run whose request names no category ends as
 * `needs_input` with the one question Sage asks (SHOP-1).
 */
import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./access";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";
import { documents, knowledgeCollections } from "./knowledge";

export const SHOPPING_STATUSES = [
  "queued",
  "running",
  "awaiting_quota",
  "needs_input",
  "done",
  "failed",
  "cancelled",
] as const;

export const shoppingRuns = pgTable(
  "shopping_runs",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    request: text("request").notNull(),
    status: text("status").notNull().default("queued"),
    /** The pipeline state (ADR-076): the checkpoint a later attempt resumes from. */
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
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, createdAt: created }) => [
    index("shopping_runs_user_created").on(userId, created),
    check("shopping_runs_status_check", oneOf("status", SHOPPING_STATUSES)),
    check("shopping_runs_request_check", sql`char_length(request) between 3 and 500`),
    check(
      "shopping_runs_failure_check",
      sql`failure_code is null or failure_code ~ '^[a-z_]{1,60}$'`,
    ),
    check("shopping_runs_tokens_check", sql`estimated_tokens > 0`),
  ],
);
