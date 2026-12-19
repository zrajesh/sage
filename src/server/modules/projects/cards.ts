/**
 * Project list cards. Responsibility: turn project rows into ProjectItem records with health,
 * milestone progress and open task counts, and into the Home overview (health plus the next
 * recommended action, worst health first). Public: itemsFor, overviewFor, toMilestone, toRisk,
 * ProjectTaskReader, ProjectTaskSignals. Takes a withOwner() transaction.
 *
 * Task counts and signals come in through a ProjectTaskReader that the caller passes, so the
 * projects module never imports the tasks module (tasks depends on projects, not the reverse).
 */
import * as z from "zod/mini";
import type { Health, Milestone, ProjectItem, ProjectOverview, Risk } from "@/contracts/projects";
import { ownerToday } from "@/server/modules/access/service";
import type { Tx } from "@/server/platform/db/tx";
import { projectHealth } from "./health";
import { nextAction } from "./recommend";
import * as repository from "./repository";

/** What a project's health needs from its tasks: latest task activity and blocked task titles. */
export type PriorityConflict = { task: string; waitsOn: string };
export type ProjectTaskSignals = {
  lastActivityAt: Date | null;
  blockedTitles: string[];
  /** Open high-priority tasks waiting for open low-priority ones (PRJ-5). */
  priorityConflicts: PriorityConflict[];
};

/** Read-only view of tasks per project; the tasks module provides it (PRJ-5, ADR-028). */
export type ProjectTaskReader = {
  openTaskCounts: (tx: Tx, projectIds: string[]) => Promise<Map<string, number>>;
  projectTaskSignals: (tx: Tx, projectIds: string[]) => Promise<Map<string, ProjectTaskSignals>>;
};

function toItem(
  row: repository.ProjectRow,
  related: {
    milestones: repository.MilestoneRow[];
    risks: repository.RiskRow[];
    openTaskCount: number;
    taskSignals: ProjectTaskSignals;
  },
  clock: { today: string; now: Date },
): ProjectItem {
  const { id, name, description, objective, status, priority, start_date, target_date } = row;
  const { last_activity_at, created_at, version } = row;
  const { milestones, risks, openTaskCount, taskSignals } = related;
  const { lastActivityAt: lastTaskActivityAt, blockedTitles, priorityConflicts } = taskSignals;
  const open = milestones.filter(({ completed_at }) => completed_at === null);
  const nextDue = open.map(({ due_date }) => due_date).find((due) => due !== null) ?? null;
  return {
    id,
    name,
    description,
    objective,
    status: z.enum(["active", "paused", "completed", "archived"]).parse(status),
    priority: z.enum(["low", "medium", "high"]).parse(priority),
    startDate: start_date,
    targetDate: target_date,
    health: projectHealth(
      {
        status,
        targetDate: target_date,
        lastActivityAt: last_activity_at,
        lastTaskActivityAt,
        blockedTasks: blockedTitles,
        priorityConflicts,
        milestones: milestones.map(({ title, due_date, completed_at }) => ({
          title,
          dueDate: due_date,
          completedAt: completed_at,
        })),
        risks,
      },
      clock,
    ),
    milestones: {
      total: milestones.length,
      completed: milestones.length - open.length,
      nextDueDate: nextDue,
    },
    openTaskCount,
    // Task work counts as project activity (ADR-028 update), for the card and the next action.
    lastActivityAt: new Date(
      Math.max(last_activity_at.getTime(), lastTaskActivityAt?.getTime() ?? 0),
    ).toISOString(),
    createdAt: created_at.toISOString(),
    version,
  };
}

function groupBy<T extends { project_id: string }>(rows: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const { project_id } = row;
    groups.set(project_id, [...(groups.get(project_id) ?? []), row]);
  }
  return groups;
}

export function toMilestone(row: repository.MilestoneRow): Milestone {
  const { id, title, due_date, completed_at } = row;
  return { id, title, dueDate: due_date, completedAt: completed_at?.toISOString() ?? null };
}

const level = z.enum(["low", "medium", "high"]);

export function toRisk(row: repository.RiskRow): Risk {
  const { id, title, likelihood, impact, mitigation, status } = row;
  return {
    id,
    title,
    likelihood: level.parse(likelihood),
    impact: level.parse(impact),
    mitigation,
    status: status === "closed" ? "closed" : "open",
  };
}

type Related = Awaited<ReturnType<typeof loadRelated>>;

async function loadRelated(
  tx: Tx,
  input: { rows: repository.ProjectRow[]; tasks: ProjectTaskReader },
) {
  const { rows, tasks } = input;
  const ids = rows.map(({ id }) => id);
  const [milestones, risks, today, taskCounts, taskSignals] = await Promise.all([
    repository.milestonesOf(tx, ids),
    repository.risksOf(tx, ids),
    ownerToday(tx),
    tasks.openTaskCounts(tx, ids),
    tasks.projectTaskSignals(tx, ids),
  ]);
  return {
    milestonesBy: groupBy(milestones),
    risksBy: groupBy(risks),
    taskCounts,
    taskSignals,
    clock: { today, now: new Date() },
  };
}

function relatedOf(related: Related, id: string) {
  const { milestonesBy, risksBy, taskCounts, taskSignals } = related;
  return {
    milestones: milestonesBy.get(id) ?? [],
    risks: risksBy.get(id) ?? [],
    openTaskCount: taskCounts.get(id) ?? 0,
    taskSignals: taskSignals.get(id) ?? {
      lastActivityAt: null,
      blockedTitles: [],
      priorityConflicts: [],
    },
  };
}

export async function itemsFor(
  tx: Tx,
  input: { rows: repository.ProjectRow[]; tasks: ProjectTaskReader },
): Promise<ProjectItem[]> {
  const { rows } = input;
  const related = await loadRelated(tx, input);
  const { clock } = related;
  return rows.map((row) => toItem(row, relatedOf(related, row.id), clock));
}

/** Worst first, so the project that needs attention is at the top of Home. */
const HEALTH_ORDER: Record<Health["level"], number> = {
  off_track: 0,
  at_risk: 1,
  stale: 2,
  on_track: 3,
  inactive: 4,
};

/** Health and next action of each project, worst health first, then most recently active. */
export async function overviewFor(
  tx: Tx,
  input: { rows: repository.ProjectRow[]; tasks: ProjectTaskReader },
): Promise<ProjectOverview[]> {
  const { rows } = input;
  const related = await loadRelated(tx, input);
  const { clock } = related;
  const overviews = rows.map((row) => {
    const projectRelated = relatedOf(related, row.id);
    const { milestones, risks } = projectRelated;
    const project = toItem(row, projectRelated, clock);
    const { id, name, health, lastActivityAt } = project;
    const records = { project, milestones: milestones.map(toMilestone), risks: risks.map(toRisk) };
    return { id, name, health, nextAction: nextAction(records, clock), lastActivityAt };
  });
  return overviews.sort((a, b) => {
    const { health: healthA, lastActivityAt: activeA } = a;
    const { health: healthB, lastActivityAt: activeB } = b;
    return (
      HEALTH_ORDER[healthA.level] - HEALTH_ORDER[healthB.level] || activeB.localeCompare(activeA)
    );
  });
}
