/**
 * Projects (PRJ-1 to PRJ-3, data model section 2): projects with milestones, decisions, risks and an
 * activity history written from real events. Child rows reference (project id, owner id) together,
 * so a foreign key, which row-level security does not cover, can never point at another owner's
 * project. Single-owner product: `project_members` is not needed in release 1 (ADR-028).
 */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./access";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";

export const PROJECT_STATUSES = ["active", "paused", "completed", "archived"] as const;
export const PROJECT_PRIORITIES = ["low", "medium", "high"] as const;
export const RISK_LEVELS = ["low", "medium", "high"] as const;
export const RISK_STATUSES = ["open", "closed"] as const;
export const ACTIVITY_KINDS = [
  "project_created",
  "project_updated",
  "status_changed",
  "milestone_added",
  "milestone_updated",
  "milestone_completed",
  "milestone_reopened",
  "milestone_deleted",
  "decision_recorded",
  "risk_added",
  "risk_updated",
  "risk_closed",
] as const;

export const projects = pgTable(
  "projects",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    objective: text("objective").notNull().default(""),
    status: text("status").notNull().default("active"),
    priority: text("priority").notNull().default("medium"),
    startDate: date("start_date"),
    targetDate: date("target_date"),
    /** Time of the newest activity row, kept here so lists and health need no extra query. */
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true }).notNull().defaultNow(),
    /** Optimistic concurrency (architecture 02, section 5): an edit names the version it read. */
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ id, userId, status, name }) => [
    uniqueIndex("projects_id_owner").on(id, userId),
    uniqueIndex("projects_name").on(userId, sql`lower(${name})`),
    index("projects_owner_status").on(userId, status),
    check("projects_status_check", oneOf("status", PROJECT_STATUSES)),
    check("projects_priority_check", oneOf("priority", PROJECT_PRIORITIES)),
    check("projects_name_check", sql`char_length(name) between 1 and 120`),
    check(
      "projects_text_check",
      sql`char_length(description) <= 4000 and char_length(objective) <= 1000`,
    ),
    check(
      "projects_dates_check",
      sql`start_date is null or target_date is null or start_date <= target_date`,
    ),
  ],
);

const projectRef = () => uuid("project_id").notNull();

/** Composite reference to the owner's own project; deleting the project removes its rows. */
const ownProject = (table: { projectId: AnyPgColumn; userId: AnyPgColumn }, name: string) => {
  const { projectId, userId } = table;
  const { id: parentId, userId: parentOwner } = projects;
  return foreignKey({
    name,
    columns: [projectId, userId],
    foreignColumns: [parentId, parentOwner],
  }).onDelete("cascade");
};

export const projectMilestones = pgTable(
  "project_milestones",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    projectId: projectRef(),
    title: text("title").notNull(),
    dueDate: date("due_date"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ projectId, userId, dueDate }) => [
    ownProject({ projectId, userId }, "project_milestones_project_fk"),
    index("project_milestones_project").on(projectId, dueDate),
    check("project_milestones_title_check", sql`char_length(title) between 1 and 200`),
  ],
);

export const projectDecisions = pgTable(
  "project_decisions",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    projectId: projectRef(),
    decidedOn: date("decided_on").notNull(),
    decision: text("decision").notNull(),
    reason: text("reason").notNull().default(""),
    alternatives: text("alternatives").notNull().default(""),
    createdAt: createdAt(),
  },
  ({ projectId, userId, decidedOn }) => [
    ownProject({ projectId, userId }, "project_decisions_project_fk"),
    index("project_decisions_project").on(projectId, decidedOn),
    check(
      "project_decisions_text_check",
      sql`char_length(decision) between 1 and 1000 and char_length(reason) <= 2000 and char_length(alternatives) <= 2000`,
    ),
  ],
);

export const projectRisks = pgTable(
  "project_risks",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    projectId: projectRef(),
    title: text("title").notNull(),
    likelihood: text("likelihood").notNull().default("medium"),
    impact: text("impact").notNull().default("medium"),
    mitigation: text("mitigation").notNull().default(""),
    status: text("status").notNull().default("open"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ projectId, userId, status }) => [
    ownProject({ projectId, userId }, "project_risks_project_fk"),
    index("project_risks_project").on(projectId, status),
    check("project_risks_likelihood_check", oneOf("likelihood", RISK_LEVELS)),
    check("project_risks_impact_check", oneOf("impact", RISK_LEVELS)),
    check("project_risks_status_check", oneOf("status", RISK_STATUSES)),
    check(
      "project_risks_text_check",
      sql`char_length(title) between 1 and 300 and char_length(mitigation) <= 2000`,
    ),
  ],
);

/** Append-only history of what happened in a project (PRJ-3). Summaries are written by code, never by a model. */
export const projectActivities = pgTable(
  "project_activities",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    projectId: projectRef(),
    kind: text("kind").notNull(),
    summary: text("summary").notNull(),
    /** The milestone, decision or risk the event is about, if any. */
    subjectId: uuid("subject_id"),
    createdAt: createdAt(),
  },
  ({ projectId, userId, createdAt }) => [
    ownProject({ projectId, userId }, "project_activities_project_fk"),
    index("project_activities_project_created").on(projectId, createdAt),
    check("project_activities_kind_check", oneOf("kind", ACTIVITY_KINDS)),
    check("project_activities_summary_check", sql`char_length(summary) between 1 and 500`),
  ],
);
