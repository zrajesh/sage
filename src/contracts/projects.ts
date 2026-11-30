/** Project contracts shared by the API and the interface (PRJ-1 to PRJ-5). */
import { z } from "zod";

export const PROJECT_STATUS_VALUES = ["active", "paused", "completed", "archived"] as const;
export const PROJECT_PRIORITY_VALUES = ["low", "medium", "high"] as const;
export const RISK_LEVEL_VALUES = ["low", "medium", "high"] as const;
export const HEALTH_VALUES = ["on_track", "at_risk", "off_track", "stale", "inactive"] as const;

const isoDate = z.iso.date();
const optionalText = (max: number) => z.string().trim().max(max).default("");

export const healthSchema = z.object({
  level: z.enum(HEALTH_VALUES),
  /** Plain sentences, each from a stored record, so the pill can explain itself. */
  reasons: z.array(z.string()),
});

export const projectItemSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  objective: z.string(),
  status: z.enum(PROJECT_STATUS_VALUES),
  priority: z.enum(PROJECT_PRIORITY_VALUES),
  startDate: isoDate.nullable(),
  targetDate: isoDate.nullable(),
  health: healthSchema,
  milestones: z.object({
    total: z.number().int().nonnegative(),
    completed: z.number().int().nonnegative(),
    nextDueDate: isoDate.nullable(),
  }),
  /** Top-level tasks of the project that still need work (inbox, planned, in progress, blocked). */
  openTaskCount: z.number().int().nonnegative(),
  lastActivityAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  /** Sent back with an edit; a stale version is refused with 409 (architecture 02, section 5). */
  version: z.number().int().positive(),
});

export const projectListSchema = z.object({ items: z.array(projectItemSchema) });

const datesInOrder = (value: {
  startDate?: string | null | undefined;
  targetDate?: string | null | undefined;
}) => {
  const { startDate = null, targetDate = null } = value;
  return startDate === null || targetDate === null || startDate <= targetDate;
};
const DATES_MESSAGE = { message: "The start date must be on or before the target date." };

export const createProjectBodySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: optionalText(4000),
    objective: optionalText(1000),
    priority: z.enum(PROJECT_PRIORITY_VALUES).default("medium"),
    startDate: isoDate.nullable().default(null),
    targetDate: isoDate.nullable().default(null),
  })
  .refine(datesInOrder, DATES_MESSAGE);

export const updateProjectBodySchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(4000),
    objective: z.string().trim().max(1000),
    status: z.enum(PROJECT_STATUS_VALUES),
    priority: z.enum(PROJECT_PRIORITY_VALUES),
    startDate: isoDate.nullable(),
    targetDate: isoDate.nullable(),
  })
  .partial()
  .extend({ version: z.number().int().positive() })
  .refine(datesInOrder, DATES_MESSAGE);

export const milestoneSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  dueDate: isoDate.nullable(),
  completedAt: z.iso.datetime().nullable(),
});

export const milestoneBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  dueDate: isoDate.nullable().default(null),
});

export const updateMilestoneBodySchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    dueDate: isoDate.nullable(),
    isCompleted: z.boolean(),
  })
  .partial();

export const decisionSchema = z.object({
  id: z.uuid(),
  decidedOn: isoDate,
  decision: z.string(),
  reason: z.string(),
  alternatives: z.string(),
});

export const decisionBodySchema = z.object({
  decidedOn: isoDate,
  decision: z.string().trim().min(1).max(1000),
  reason: optionalText(2000),
  alternatives: optionalText(2000),
});

export const riskSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  likelihood: z.enum(RISK_LEVEL_VALUES),
  impact: z.enum(RISK_LEVEL_VALUES),
  mitigation: z.string(),
  status: z.enum(["open", "closed"]),
});

export const riskBodySchema = z.object({
  title: z.string().trim().min(1).max(300),
  likelihood: z.enum(RISK_LEVEL_VALUES).default("medium"),
  impact: z.enum(RISK_LEVEL_VALUES).default("medium"),
  mitigation: optionalText(2000),
});

export const updateRiskBodySchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    likelihood: z.enum(RISK_LEVEL_VALUES),
    impact: z.enum(RISK_LEVEL_VALUES),
    mitigation: z.string().trim().max(2000),
    status: z.enum(["open", "closed"]),
  })
  .partial();

export const activitySchema = z.object({
  id: z.uuid(),
  kind: z.string(),
  summary: z.string(),
  createdAt: z.iso.datetime(),
});

export const REPORT_SOURCE_KINDS = [
  "project",
  "milestone",
  "decision",
  "risk",
  "activity",
] as const;

/** One statement of a status report and the stored record it comes from (PRJ-4). */
export const reportLineSchema = z.object({
  text: z.string(),
  source: z.object({ kind: z.enum(REPORT_SOURCE_KINDS), id: z.uuid() }),
});

export const projectDetailSchema = z.object({
  project: projectItemSchema,
  milestones: z.array(milestoneSchema),
  decisions: z.array(decisionSchema),
  risks: z.array(riskSchema),
  activity: z.array(activitySchema),
  /** The next recommended action, from stored records, with the record it comes from. */
  recommendation: reportLineSchema,
});

export const statusReportSchema = z.object({
  projectId: z.uuid(),
  projectName: z.string(),
  generatedAt: z.iso.datetime(),
  /** The owner's date when the report was made, in their time zone (all report dates use it). */
  day: isoDate,
  /** Activity and decisions are reported for this many days before `generatedAt`. */
  periodDays: z.number().int().positive(),
  sections: z.array(z.object({ title: z.string(), lines: z.array(reportLineSchema) })),
});

/** One project on Home (HOME-1): its health and the next recommended action, worst health first. */
export const projectOverviewSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  health: healthSchema,
  nextAction: reportLineSchema,
  lastActivityAt: z.iso.datetime(),
});

export const projectOverviewListSchema = z.object({
  items: z.array(projectOverviewSchema),
  /** Active projects in all; `items` holds the first few. */
  total: z.number().int().nonnegative(),
});

export type ReportLine = z.infer<typeof reportLineSchema>;
export type ProjectOverview = z.infer<typeof projectOverviewSchema>;
export type ProjectOverviewList = z.infer<typeof projectOverviewListSchema>;
export type Milestone = z.infer<typeof milestoneSchema>;
export type Risk = z.infer<typeof riskSchema>;
export type StatusReport = z.infer<typeof statusReportSchema>;
export type Health = z.infer<typeof healthSchema>;
export type ProjectItem = z.infer<typeof projectItemSchema>;
export type ProjectDetail = z.infer<typeof projectDetailSchema>;
export type CreateProjectBody = z.infer<typeof createProjectBodySchema>;
export type UpdateProjectBody = z.infer<typeof updateProjectBodySchema>;
export type MilestoneBody = z.infer<typeof milestoneBodySchema>;
export type DecisionBody = z.infer<typeof decisionBodySchema>;
export type RiskBody = z.infer<typeof riskBodySchema>;
export type UpdateMilestoneBody = z.infer<typeof updateMilestoneBodySchema>;
export type UpdateRiskBody = z.infer<typeof updateRiskBodySchema>;
