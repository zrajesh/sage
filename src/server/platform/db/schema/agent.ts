/** Agent runs, steps, tools, executions and approvals (architecture 03 and 04). */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  customType,
  index,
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
import { conversations } from "./conversations";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

export const RUN_STATUSES = [
  "queued",
  "running",
  "awaiting_approval",
  "awaiting_quota",
  "completed",
  "failed",
  "cancelled",
] as const;
export const RUN_DRIVERS = ["stream", "workflow"] as const;
/** What a chat reply's run was asked for (AGT-1; classified in src/server/agent/intent.ts). */
export const RUN_INTENTS = [
  "question",
  "research",
  "engineering",
  "project",
  "task",
  "planning",
  "external_action",
  "knowledge",
] as const;
export type RunIntent = (typeof RUN_INTENTS)[number];

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    /** A sub-run's parent (delegation, depth limit 1; ADR-085). Ends with its parent. */
    parentRunId: uuid("parent_run_id").references((): AnyPgColumn => agentRuns.id, {
      onDelete: "cascade",
    }),
    /** A sub-run's key: the parent's delegate call, so a resumed parent finds the same sub-run. */
    delegationKey: text("delegation_key"),
    status: text("status").notNull().default("queued"),
    driver: text("driver").notNull().default("stream"),
    isTainted: boolean("is_tainted").notNull().default(false),
    limits: jsonb("limits")
      .notNull()
      .default(sql`'{}'::jsonb`),
    counters: jsonb("counters")
      .notNull()
      .default(sql`'{}'::jsonb`),
    promptVersion: text("prompt_version"),
    isCancelRequested: boolean("cancel_requested").notNull().default(false),
    errorCode: text("error_code"),
    version: integer("version").notNull().default(1),
    /** Workflow-driven runs: the loop's last checkpoint, so a later attempt resumes it (ADR-052). */
    state: jsonb("state"),
    /** Fences checkpoint writes: a worker that lost its lease cannot overwrite a newer checkpoint. */
    checkpointSeq: integer("checkpoint_seq").notNull().default(0),
    /** While awaiting quota: when the run resumes (shown to the owner). */
    resumeAt: timestamp("resume_at", { withTimezone: true }),
    /** Chat replies: the classified intent of the owner's message (AGT-1); null for other runs. */
    intent: text("intent"),
    /**
     * Chat replies: milliseconds from the owner's message until the reply's first words were sent
     * (the monitoring screen's "Median reply start"); null for other runs and failed replies.
     */
    replyStartMs: integer("reply_start_ms"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, createdAt, parentRunId, delegationKey }) => [
    index("agent_runs_user_created").on(userId, createdAt),
    /** The shell's activity line counts these every few seconds while work runs (ADR-184). */
    index("agent_runs_user_working")
      .on(userId)
      .where(sql`status in ('queued', 'running')`),
    unique("agent_runs_parent_delegation").on(parentRunId, delegationKey),
    check("agent_runs_status_check", oneOf("status", RUN_STATUSES)),
    check("agent_runs_driver_check", oneOf("driver", RUN_DRIVERS)),
    check("agent_runs_intent_check", oneOf("intent", RUN_INTENTS)),
    check("agent_runs_reply_start_check", sql`reply_start_ms is null or reply_start_ms >= 0`),
  ],
);

export const agentSteps = pgTable(
  "agent_steps",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentRuns.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
    kind: text("kind").notNull(),
    provider: text("provider"),
    model: text("model"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    latencyMs: integer("latency_ms"),
    status: text("status").notNull(),
    content: jsonb("content"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ runId, sequence }) => [
    unique("agent_steps_run_sequence").on(runId, sequence),
    check("agent_steps_kind_check", oneOf("kind", ["model", "tool", "plan", "summary"])),
    check("agent_steps_status_check", oneOf("status", ["ok", "error", "skipped"])),
  ],
);

export const TOOL_PERMISSION_MODES = ["off", "ask", "allow"] as const;

/** Per-owner permission for each tool; the tool definitions themselves live in code. */
export const toolPermissions = pgTable(
  "tool_permissions",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    toolId: text("tool_id").notNull(),
    mode: text("mode").notNull().default("ask"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, toolId }) => [
    unique("tool_permissions_user_tool").on(userId, toolId),
    check("tool_permissions_mode_check", oneOf("mode", TOOL_PERMISSION_MODES)),
  ],
);

export const toolExecutions = pgTable(
  "tool_executions",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentRuns.id, { onDelete: "cascade" }),
    toolId: text("tool_id").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    inputHash: bytea("input_hash").notNull(),
    status: text("status").notNull().default("started"),
    result: jsonb("result"),
    errorCategory: text("error_category"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, toolId, idempotencyKey }) => [
    unique("tool_executions_user_tool_key").on(userId, toolId, idempotencyKey),
    check(
      "tool_executions_status_check",
      oneOf("status", ["started", "succeeded", "failed", "unknown"]),
    ),
  ],
);

export const APPROVAL_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "expired",
  "consumed",
] as const;

export const approvalRequests = pgTable(
  "approval_requests",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentRuns.id, { onDelete: "cascade" }),
    toolId: text("tool_id").notNull(),
    target: text("target").notNull(),
    input: jsonb("input").notNull(),
    /** SHA-256 of tool, version and canonical input; consumption must match it exactly. */
    actionHash: bytea("action_hash").notNull(),
    risk: text("risk").notNull(),
    /** Tools whose untrusted output the run had read when it asked; shown in words (security 4). */
    untrustedSources: text("untrusted_sources")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Of those, the tools whose output screening flagged as a likely injection (ADR-142). */
    flaggedSources: text("flagged_sources")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, status }) => [
    index("approval_requests_user_status").on(userId, status),
    check("approval_requests_status_check", oneOf("status", APPROVAL_STATUSES)),
    check("approval_requests_untrusted_sources_check", sql`cardinality(untrusted_sources) <= 20`),
    check("approval_requests_flagged_sources_check", sql`cardinality(flagged_sources) <= 20`),
  ],
);
