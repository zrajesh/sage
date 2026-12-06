/**
 * Briefings (BRF-1 to BRF-4, ADR-073). One row per owner, kind and period: the daily briefing for
 * one owner-local date, or the weekly review for one week. Generating again for the same period
 * replaces the row, so the owner always sees one current briefing per day or week. The composed
 * content is JSON (validated by the briefings module when read); titles from outside Sage inside it
 * are untrusted text and are shown as text only.
 */
import { sql } from "drizzle-orm";
import { check, date, jsonb, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";
import { users } from "./access";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";

export const BRIEFING_KINDS = ["daily", "weekly"] as const;

export const briefings = pgTable(
  "briefings",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    /** Owner-local dates, inclusive: one day for a briefing, seven for a review. */
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    content: jsonb("content").notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, kind, periodStart }) => [
    // Also serves "latest of a kind" for Home (read backwards).
    unique("briefings_owner_kind_period").on(userId, kind, periodStart),
    check("briefings_kind_check", oneOf("kind", BRIEFING_KINDS)),
    check("briefings_period_check", sql`period_start <= period_end`),
  ],
);
