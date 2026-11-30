/**
 * Tasks (TSK-1 to TSK-5, data model section 2): tasks with subtasks, dependencies, comments and an
 * append-only event history. Every reference names (id, owner id) together, so a foreign key, which
 * row-level security does not cover, can never point at another owner's task or project. Decisions:
 * ADR-031.
 */
import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey as compositeKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./access";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";

export const TASK_STATUSES = [
  "inbox",
  "planned",
  "in_progress",
  "blocked",
  "completed",
  "cancelled",
  "archived",
] as const;
export const TASK_PRIORITIES = ["low", "medium", "high"] as const;
export const TASK_EVENT_KINDS = [
  "task_created",
  "task_updated",
  "status_changed",
  "subtask_added",
  "dependency_added",
  "dependency_removed",
  "comment_added",
] as const;

export const tasks = pgTable(
  "tasks",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    // Foreign key to (projects.id, user_id) with ON DELETE SET NULL (project_id), written by hand in
    // migration 0018 because the schema builder cannot name the column list for SET NULL.
    projectId: uuid("project_id"),
    /** Set for a subtask. Subtasks are one level deep and go with their parent (ADR-031). */
    parentId: uuid("parent_id"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("inbox"),
    priority: text("priority").notNull().default("medium"),
    /** First day the owner plans to work on it; with dueDate it gives a timeframe ("this weekend"). */
    scheduledOn: date("scheduled_on"),
    dueDate: date("due_date"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ id, userId, parentId, status, dueDate, projectId }) => [
    uniqueIndex("tasks_id_owner").on(id, userId),
    foreignKey({
      name: "tasks_parent_fk",
      columns: [parentId, userId],
      foreignColumns: [id, userId],
    }).onDelete("cascade"),
    index("tasks_owner_status_due").on(userId, status, dueDate),
    index("tasks_owner_project").on(userId, projectId),
    index("tasks_parent").on(parentId),
    check("tasks_status_check", oneOf("status", TASK_STATUSES)),
    check("tasks_priority_check", oneOf("priority", TASK_PRIORITIES)),
    check("tasks_title_check", sql`char_length(title) between 1 and 300`),
    check("tasks_description_check", sql`char_length(description) <= 10000`),
    check(
      "tasks_dates_check",
      sql`scheduled_on is null or due_date is null or scheduled_on <= due_date`,
    ),
    check("tasks_not_own_parent", sql`parent_id is null or parent_id <> id`),
    check("tasks_completed_check", sql`(status = 'completed') = (completed_at is not null)`),
  ],
);

/** "taskId cannot start before dependsOnId is done." Cycles are refused by the service. */
const { id: taskKey, userId: taskOwner } = tasks;

export const taskDependencies = pgTable(
  "task_dependencies",
  {
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").notNull(),
    dependsOnId: uuid("depends_on_id").notNull(),
    createdAt: createdAt(),
  },
  ({ userId, taskId, dependsOnId }) => [
    compositeKey({ name: "task_dependencies_pk", columns: [taskId, dependsOnId] }),
    foreignKey({
      name: "task_dependencies_task_fk",
      columns: [taskId, userId],
      foreignColumns: [taskKey, taskOwner],
    }).onDelete("cascade"),
    foreignKey({
      name: "task_dependencies_depends_on_fk",
      columns: [dependsOnId, userId],
      foreignColumns: [taskKey, taskOwner],
    }).onDelete("cascade"),
    index("task_dependencies_depends_on").on(dependsOnId),
    check("task_dependencies_not_self", sql`task_id <> depends_on_id`),
  ],
);

export const taskComments = pgTable(
  "task_comments",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").notNull(),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  ({ userId, taskId, createdAt }) => [
    foreignKey({
      name: "task_comments_task_fk",
      columns: [taskId, userId],
      foreignColumns: [taskKey, taskOwner],
    }).onDelete("cascade"),
    index("task_comments_task_created").on(taskId, createdAt),
    check("task_comments_body_check", sql`char_length(body) between 1 and 4000`),
  ],
);

/** Append-only history of a task (TSK-4). Summaries are written by code, never by a model. */
export const taskEvents = pgTable(
  "task_events",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").notNull(),
    kind: text("kind").notNull(),
    summary: text("summary").notNull(),
    createdAt: createdAt(),
  },
  ({ userId, taskId, createdAt }) => [
    foreignKey({
      name: "task_events_task_fk",
      columns: [taskId, userId],
      foreignColumns: [taskKey, taskOwner],
    }).onDelete("cascade"),
    index("task_events_task_created").on(taskId, createdAt),
    check("task_events_kind_check", oneOf("kind", TASK_EVENT_KINDS)),
    check("task_events_summary_check", sql`char_length(summary) between 1 and 500`),
  ],
);
