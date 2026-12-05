/**
 * MCP servers and their tools (PRD MCP; architecture 06 section 4 item 8; ADR-060). A server is a
 * remote HTTPS endpoint the owner added, with an optional bearer credential sealed with AES-256-GCM
 * (the server's ID as associated data, key version for rotation) and never returned by any API.
 * Each discovered tool is stored with a fingerprint of exactly what the model would see (name,
 * description, input schema). A tool runs only when the owner approved that fingerprint and switched
 * it on; a new or changed tool is off. Removing a server cascades to its tools.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./access";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

const SERVER_STATUSES = ["active", "needs_attention"] as const;
const REVIEW_STATES = ["new", "approved", "changed", "removed"] as const;
const EFFECTS = ["none", "act"] as const;

export const mcpServers = pgTable(
  "mcp_servers",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    /** needs_attention: the last discovery failed (unreachable, refused credentials, bad answer). */
    status: text("status").notNull().default("active"),
    lastErrorCode: text("last_error_code"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    credentialCiphertext: bytea("credential_ciphertext"),
    credentialNonce: bytea("credential_nonce"),
    credentialKeyVersion: integer("credential_key_version"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, url }) => [
    unique("mcp_servers_owner_url").on(userId, url),
    check("mcp_servers_status_check", oneOf("status", SERVER_STATUSES)),
    check("mcp_servers_name_check", sql`char_length(name) between 1 and 80`),
    check("mcp_servers_url_check", sql`url ~ '^https://' and char_length(url) <= 2000`),
    check(
      "mcp_servers_error_check",
      sql`last_error_code is null or last_error_code ~ '^[a-z_]{1,60}$'`,
    ),
    check(
      "mcp_servers_credential_check",
      sql`(credential_ciphertext is null and credential_nonce is null and credential_key_version is null)
        or (credential_ciphertext is not null and octet_length(credential_nonce) = 12 and credential_key_version > 0)`,
    ),
  ],
);

export const mcpTools = pgTable(
  "mcp_tools",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    serverId: uuid("server_id")
      .notNull()
      .references(() => mcpServers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Untrusted text from the server; shown to the owner for review, never as instructions. */
    description: text("description").notNull(),
    inputSchema: jsonb("input_schema").notNull(),
    fingerprint: text("fingerprint").notNull(),
    reviewState: text("review_state").notNull().default("new"),
    isEnabled: boolean("is_enabled").notNull().default(false),
    /** The owner's review: "act" (default) treats every call as acting outside Sage (ACT-3). */
    effect: text("effect").notNull().default("act"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ serverId, name }) => [
    unique("mcp_tools_server_name").on(serverId, name),
    check("mcp_tools_name_check", sql`name ~ '^[A-Za-z0-9_.-]{1,128}$'`),
    check("mcp_tools_description_check", sql`char_length(description) <= 4000`),
    check("mcp_tools_fingerprint_check", sql`fingerprint ~ '^[0-9a-f]{64}$'`),
    check("mcp_tools_review_state_check", oneOf("review_state", REVIEW_STATES)),
    check("mcp_tools_effect_check", oneOf("effect", EFFECTS)),
    check("mcp_tools_enabled_check", sql`not is_enabled or review_state = 'approved'`),
  ],
);
