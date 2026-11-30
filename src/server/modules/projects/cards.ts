/**
 * Project list cards. Responsibility: turn project rows into ProjectItem records with health,
 * milestone progress and open task counts. Public: itemsFor. Takes a withOwner() transaction.
 */
import { z } from "zod";
import type { ProjectItem } from "@/contracts/projects";
import { openTaskCounts } from "@/server/modules/tasks/service";
import type { Tx } from "@/server/platform/db/tx";
import { projectHealth } from "./health";
import * as repository from "./repository";

function toItem(
  row: repository.ProjectRow,
  related: {
    milestones: repository.MilestoneRow[];
    risks: repository.RiskRow[];
    openTaskCount: number;
  },
  clock: { today: string; now: Date },
): ProjectItem {
  const { id, name, description, objective, status, priority, start_date, target_date } = row;
  const { last_activity_at, created_at, version } = row;
  const { milestones, risks, openTaskCount } = related;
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
    lastActivityAt: last_activity_at.toISOString(),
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

export async function itemsFor(tx: Tx, rows: repository.ProjectRow[]): Promise<ProjectItem[]> {
  const ids = rows.map(({ id }) => id);
  const [milestones, risks, today, taskCounts] = await Promise.all([
    repository.milestonesOf(tx, ids),
    repository.risksOf(tx, ids),
    repository.ownerToday(tx),
    openTaskCounts(tx, ids),
  ]);
  const milestonesBy = groupBy(milestones);
  const risksBy = groupBy(risks);
  const clock = { today, now: new Date() };
  return rows.map((row) =>
    toItem(
      row,
      {
        milestones: milestonesBy.get(row.id) ?? [],
        risks: risksBy.get(row.id) ?? [],
        openTaskCount: taskCounts.get(row.id) ?? 0,
      },
      clock,
    ),
  );
}
