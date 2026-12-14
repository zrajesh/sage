/**
 * GitHub integration (PRD GH; architecture 03; ADR-057). github_repositories holds the repositories
 * the owner chose (GH-1): nothing else is readable, and writes need access "write" (GH-4).
 * webhook_events records each signed delivery once per owner (duplicates ignored by delivery ID,
 * architecture 07, and by the signed body's hash, so a replay under a fresh delivery ID is dropped
 * too) with a short summary, never the raw payload. Rows are kept 7 days (architecture 03).
 */
import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";
import { users } from "./access";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";

const ACCESS = ["read", "write"] as const;
const SOURCES = ["github"] as const;
const EVENT_KINDS = ["pull_request_opened", "issue_opened", "check_failed"] as const;
const FULL_NAME = sql`full_name ~ '^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$'`;

export const githubRepositories = pgTable(
  "github_repositories",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    access: text("access").notNull().default("read"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, fullName }) => [
    unique("github_repositories_owner_name").on(userId, fullName),
    check("github_repositories_access_check", oneOf("access", ACCESS)),
    check("github_repositories_name_check", FULL_NAME),
  ],
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    deliveryId: text("delivery_id").notNull(),
    kind: text("kind").notNull(),
    repository: text("repository").notNull(),
    /** Issue or pull request number; null for check failures. */
    number: integer("number"),
    /** Untrusted text from the provider, shown as data only. */
    title: text("title").notNull(),
    /** SHA-256 of the signed body (hex); null only for rows recorded before replays were checked. */
    bodyHash: text("body_hash"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  ({ userId, source, deliveryId, bodyHash, receivedAt }) => [
    unique("webhook_events_owner_delivery").on(userId, source, deliveryId),
    unique("webhook_events_owner_body").on(userId, source, bodyHash),
    // Newest events first for the GitHub card.
    index("webhook_events_owner_received").on(userId, source, receivedAt),
    check("webhook_events_source_check", oneOf("source", SOURCES)),
    check("webhook_events_kind_check", oneOf("kind", EVENT_KINDS)),
    check("webhook_events_delivery_check", sql`char_length(delivery_id) between 1 and 100`),
    check("webhook_events_title_check", sql`char_length(title) <= 300`),
    check("webhook_events_body_hash_check", sql`body_hash is null or body_hash ~ '^[0-9a-f]{64}$'`),
  ],
);
