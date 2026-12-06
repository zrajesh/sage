/**
 * Shopping runs (SHOP-1 to SHOP-8, ADR-076). One row per shopping research run: the owner's request,
 * the run's status, and the pipeline's JSON state as its checkpoint (validated by the shopping module
 * when read), fenced like research reports (ADR-065). A finished comparison is filed in Knowledge as
 * a document; the row keeps a link to it. A run whose request names no category ends as
 * `needs_input` with the one question Sage asks (SHOP-1).
 */
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./access";
import { automationDefinitions, automationRuns } from "./automations";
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
  ({ userId, createdAt: created, collectionId, documentId }) => [
    index("shopping_runs_user_created").on(userId, created),
    // Deleting a document or collection sets these to null: indexed so that stays a lookup.
    index("shopping_runs_collection").on(collectionId),
    index("shopping_runs_document").on(documentId),
    check("shopping_runs_status_check", oneOf("status", SHOPPING_STATUSES)),
    check("shopping_runs_request_check", sql`char_length(request) between 3 and 500`),
    check(
      "shopping_runs_failure_check",
      sql`failure_code is null or failure_code ~ '^[a-z_]{1,60}$'`,
    ),
    check("shopping_runs_tokens_check", sql`estimated_tokens > 0`),
  ],
);

export const PRICE_CHECK_STATUSES = ["priced", "no_price"] as const;

/**
 * Price checks (SHOP-6, ADR-078). One row per run of a price-watch automation: the lowest price its
 * store pages stated, or `no_price` when no page could be read or none stated a price in the
 * watched currency. The latest priced check is the price the next check compares against. One row
 * per automation run, so a retried check never notifies twice.
 */
export const priceChecks = pgTable(
  "price_checks",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    automationId: uuid("automation_id")
      .notNull()
      .references(() => automationDefinitions.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => automationRuns.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }),
    currency: text("currency").notNull(),
    /** The store page that stated the lowest price. */
    url: text("url"),
    pagesRead: integer("pages_read").notNull(),
    pagesBlocked: integer("pages_blocked").notNull(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  ({ automationId, runId, checkedAt }) => [
    uniqueIndex("price_checks_run").on(runId),
    index("price_checks_automation_checked").on(automationId, checkedAt),
    check("price_checks_status_check", oneOf("status", PRICE_CHECK_STATUSES)),
    check(
      "price_checks_amount_check",
      sql`(status = 'priced') = (amount is not null and amount > 0 and url is not null)`,
    ),
    check("price_checks_currency_check", sql`currency ~ '^[A-Z]{3}$'`),
    check("price_checks_pages_check", sql`pages_read >= 0 and pages_blocked >= 0`),
  ],
);
