/** Access tables: who may sign in, who is signed in. */
import { sql } from "drizzle-orm";
import {
  check,
  customType,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  jsonb,
} from "drizzle-orm/pg-core";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

export const users = pgTable("users", {
  id: primaryKey(),
  githubId: text("github_id").notNull().unique(),
  login: text("login").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** The allowlist of identities that may sign in. Read before a user exists, so no row security. */
export const allowedIdentities = pgTable(
  "allowed_identities",
  {
    id: primaryKey(),
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    createdAt: createdAt(),
  },
  ({ provider, externalId }) => [
    uniqueIndex("allowed_identities_provider_external_id").on(provider, externalId),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: bytea("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId }) => [index("sessions_user_id").on(userId)],
);

export const userProfiles = pgTable("user_profiles", {
  userId: ownerId()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull().default(""),
  timeZone: text("time_zone").notNull().default("UTC"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const userSettings = pgTable(
  "user_settings",
  {
    userId: ownerId()
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    theme: text("theme").notNull().default("system"),
    settings: jsonb("settings")
      .notNull()
      .default(sql`'{}'::jsonb`),
    /** When the owner last downloaded a backup; the monthly reminder counts from it (ADR-152). */
    backupDownloadedAt: timestamp("backup_downloaded_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ theme }) => [
    check("user_settings_theme_check", oneOf(theme.name, ["light", "dark", "system"])),
  ],
);
