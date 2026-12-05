/**
 * Integrations (PRD INT; architecture 03 and 06; ADR-056). An account is the owner's connection to
 * one provider (at most one per provider): who it is at the provider, the scopes actually granted
 * and its health. Its credentials live in a separate table, sealed with AES-256-GCM (record ID as
 * associated data, key version for rotation) and never returned by any API. Disconnecting deletes
 * the account, which cascades to the credentials. History is kept in audit_logs.
 */
import { sql } from "drizzle-orm";
import {
  check,
  customType,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./access";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

const PROVIDERS = ["github", "google"] as const;
const STATUSES = ["active", "needs_reconnect"] as const;

export const integrationAccounts = pgTable(
  "integration_accounts",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalAccountId: text("external_account_id").notNull(),
    /** Shown to the owner: the login or address at the provider. */
    accountLabel: text("account_label").notNull(),
    scopes: text("scopes").array().notNull(),
    /** needs_reconnect: the grant was revoked or its credentials can no longer be read. */
    status: text("status").notNull().default("active"),
    lastErrorCode: text("last_error_code"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, provider }) => [
    unique("integration_accounts_owner_provider").on(userId, provider),
    check("integration_accounts_provider_check", oneOf("provider", PROVIDERS)),
    check("integration_accounts_status_check", oneOf("status", STATUSES)),
    check(
      "integration_accounts_error_check",
      sql`last_error_code is null or last_error_code ~ '^[a-z_]{1,60}$'`,
    ),
    check("integration_accounts_label_check", sql`char_length(account_label) between 1 and 200`),
  ],
);

export const integrationCredentials = pgTable(
  "integration_credentials",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => integrationAccounts.id, { onDelete: "cascade" }),
    ciphertext: bytea("ciphertext").notNull(),
    nonce: bytea("nonce").notNull(),
    keyVersion: integer("key_version").notNull(),
    /** When the sealed access token stops working; null when it does not expire. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ accountId }) => [
    unique("integration_credentials_account").on(accountId),
    check("integration_credentials_nonce_check", sql`octet_length(nonce) = 12`),
    check("integration_credentials_key_version_check", sql`key_version > 0`),
  ],
);
