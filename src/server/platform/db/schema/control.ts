/** Control tables: audit, idempotency, rate limits and the model quota ledger. */
import { sql } from "drizzle-orm";
import {
  bigint,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey as compositeKey,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { users } from "./access";
import { createdAt, ownerId, primaryKey } from "./common";

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    target: text("target"),
    details: jsonb("details")
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: createdAt(),
  },
  ({ userId, target, createdAt }) => [
    index("audit_logs_user_created").on(userId, createdAt),
    // History of one integration, server or tool (integrations Manage sheet).
    index("audit_logs_user_target_created").on(userId, target, createdAt),
  ],
);

/** Stored for 24 hours; the same key with a different request hash is a 409. */
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    statusCode: integer("status_code"),
    response: jsonb("response"),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  ({ userId, key }) => [compositeKey({ columns: [userId, key] })],
);

/** Fixed-window counters. Keyed by caller and action, so they hold no personal content. */
export const rateLimitBuckets = pgTable(
  "rate_limit_buckets",
  {
    bucket: text("bucket").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(0),
  },
  ({ bucket, windowStart }) => [compositeKey({ columns: [bucket, windowStart] })],
);

/** Provider-level quota accounting (reserve, then settle). Not owner data, so no row security. */
export const quotaLedger = pgTable(
  "quota_ledger",
  {
    id: primaryKey(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    windowKind: text("window_kind").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    requestsReserved: integer("requests_reserved").notNull().default(0),
    requestsUsed: integer("requests_used").notNull().default(0),
    tokensReserved: bigint("tokens_reserved", { mode: "number" }).notNull().default(0),
    tokensUsed: bigint("tokens_used", { mode: "number" }).notNull().default(0),
    createdAt: createdAt(),
  },
  ({ provider, model, windowKind, windowStart }) => [
    unique("quota_ledger_window").on(provider, model, windowKind, windowStart),
  ],
);

/** One row per model call, for the usage screen and quota reconciliation. Owner data, so row security applies. */
export const usageRecords = pgTable(
  "usage_records",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    runId: text("run_id"),
    routeKey: text("route_key").notNull(),
    tier: text("tier").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    latencyMs: integer("latency_ms"),
    createdAt: createdAt(),
  },
  ({ userId, createdAt: created }) => [index("usage_records_user_created").on(userId, created)],
);
