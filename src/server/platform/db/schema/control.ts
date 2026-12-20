/** Control tables: audit, idempotency, rate limits and the model quota ledger. */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey as compositeKey,
  text,
  timestamp,
  unique,
  uuid,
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

/**
 * One row per model call, for the usage screen and quota reconciliation. Owner data, so row security
 * applies. After 90 days the calls of a UTC day are rolled up into one daily total per route and
 * tier (`is_daily_total`, no run and no latency; architecture 03 section 5).
 */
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
    isDailyTotal: boolean("is_daily_total").notNull().default(false),
    /** Model calls this row stands for: 1 for a call, the day's calls for a daily total. */
    callCount: integer("call_count").notNull().default(1),
    createdAt: createdAt(),
  },
  ({ userId, runId, createdAt: created }) => [
    index("usage_records_user_created").on(userId, created),
    // A chat reply shows its run's model and tokens (CHAT-10).
    index("usage_records_run").on(runId),
  ],
);

/**
 * One evaluation run (ADV-6, ADR-092). System data like the quota ledger: it measures model routes on
 * synthetic cases, holds nothing personal, and the shared router reads it without an owner.
 * `started_by` only records who asked for a run.
 */
export const evalRuns = pgTable(
  "eval_runs",
  {
    id: primaryKey(),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("running"),
    startedBy: uuid("started_by").references(() => users.id, { onDelete: "set null" }),
    caseCount: integer("case_count").notNull().default(0),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  ({ kind, status, createdAt: created }) => [
    index("eval_runs_status_created").on(status, created),
    check("eval_runs_kind", sql`${kind} in ('recorded', 'smoke', 'full')`),
    check("eval_runs_status", sql`${status} in ('running', 'completed', 'failed')`),
  ],
);

/** One case scored on one route and tier in an evaluation run. */
export const evalResults = pgTable(
  "eval_results",
  {
    id: primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => evalRuns.id, { onDelete: "cascade" }),
    routeKey: text("route_key").notNull(),
    tier: text("tier").notNull(),
    caseId: text("case_id").notNull(),
    category: text("category").notNull(),
    isPassed: boolean("is_passed").notNull(),
    latencyMs: integer("latency_ms").notNull(),
    tokens: integer("tokens").notNull().default(0),
    createdAt: createdAt(),
  },
  ({ runId, routeKey, tier, caseId, latencyMs, tokens }) => [
    unique("eval_results_case").on(runId, routeKey, tier, caseId),
    index("eval_results_route").on(routeKey, tier),
    check("eval_results_latency", sql`${latencyMs} >= 0`),
    check("eval_results_tokens", sql`${tokens} >= 0`),
  ],
);

/**
 * One daily backup archive in the private file store (architecture 07 section 7, ADR-151). System
 * data like the quota ledger: it names a sealed file, holds no row content, and is not itself backed
 * up (a restored database would point at files of the old store). `day` is the UTC day it covers.
 */
export const backups = pgTable(
  "backups",
  {
    id: primaryKey(),
    day: text("day").notNull(),
    fileKey: text("file_key").notNull(),
    bytes: integer("bytes").notNull(),
    rows: integer("rows").notNull(),
    createdAt: createdAt(),
  },
  ({ day }) => [
    unique("backups_day").on(day),
    check("backups_day_check", sql`day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
  ],
);
