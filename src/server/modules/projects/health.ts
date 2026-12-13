/**
 * Project health (PRJ-5, design 04 sections 7 and 8). Responsibility: one level and the reasons
 * behind it, computed only from stored records, never from a model. Public: projectHealth.
 * Rules (ADR-028): an overdue open milestone or a passed target date is off track; an open
 * milestone due within 7 days, an open risk that is high in both likelihood and impact, a blocked
 * task, or a priority conflict (a high-priority task waiting for a low-priority one, ADR-106) is at risk; no activity on the project or its tasks for 14 days is stale; paused, completed and archived projects are inactive.
 */
import type { Health } from "@/contracts/projects";

export const STALE_DAYS = 14;
export const SOON_DAYS = 7;
const DAY_MS = 86_400_000;

export type HealthInput = {
  status: string;
  targetDate: string | null;
  lastActivityAt: Date;
  /** The latest change to one of the project's tasks, or null when it has none. */
  lastTaskActivityAt?: Date | null;
  /** Titles of the project's blocked tasks. */
  blockedTasks?: string[];
  /** Open high-priority tasks waiting for open low-priority ones. */
  priorityConflicts?: { task: string; waitsOn: string }[];
  milestones: { title: string; dueDate: string | null; completedAt: Date | null }[];
  risks: { title: string; likelihood: string; impact: string; status: string }[];
};

/** Whole days from `from` to `to`, both ISO dates (YYYY-MM-DD). */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

function offTrackReasons(input: HealthInput, today: string): string[] {
  const { targetDate, milestones } = input;
  const reasons = milestones
    .filter(
      ({ completedAt, dueDate }) => completedAt === null && dueDate !== null && dueDate < today,
    )
    .map(({ title, dueDate }) => `Milestone "${title}" was due ${dueDate ?? ""}.`);
  if (targetDate !== null && targetDate < today) {
    reasons.push(`The target date ${targetDate} has passed.`);
  }
  return reasons;
}

function atRiskReasons(input: HealthInput, today: string): string[] {
  const { milestones, risks, blockedTasks = [], priorityConflicts = [] } = input;
  const soon = milestones
    .filter(({ completedAt, dueDate }) => {
      if (completedAt !== null || dueDate === null) return false;
      const days = daysBetween(today, dueDate);
      return days >= 0 && days <= SOON_DAYS;
    })
    .map(({ title, dueDate }) => `Milestone "${title}" is due ${dueDate ?? ""}.`);
  const severe = risks
    .filter(
      ({ status, likelihood, impact }) =>
        status === "open" && likelihood === "high" && impact === "high",
    )
    .map(({ title }) => `Open risk: ${title}.`);
  const blocked = blockedTasks.map((title) => `Task "${title}" is blocked.`);
  const conflicts = priorityConflicts.map(
    ({ task, waitsOn }) => `High-priority task "${task}" waits for low-priority task "${waitsOn}".`,
  );
  return [...soon, ...severe, ...blocked, ...conflicts];
}

/** `today` is the owner's local date (YYYY-MM-DD); `now` is used for the activity age. */
export function projectHealth(input: HealthInput, clock: { today: string; now: Date }): Health {
  const { status, lastActivityAt, lastTaskActivityAt = null } = input;
  const { today, now } = clock;
  if (status !== "active") {
    return { level: "inactive", reasons: [] };
  }
  const offTrack = offTrackReasons(input, today);
  if (offTrack.length > 0) {
    return { level: "off_track", reasons: offTrack };
  }
  const atRisk = atRiskReasons(input, today);
  if (atRisk.length > 0) {
    return { level: "at_risk", reasons: atRisk };
  }
  const latest = Math.max(lastActivityAt.getTime(), lastTaskActivityAt?.getTime() ?? 0);
  const idleDays = Math.floor((now.getTime() - latest) / DAY_MS);
  if (idleDays >= STALE_DAYS) {
    return { level: "stale", reasons: [`No activity for ${idleDays} days.`] };
  }
  return { level: "on_track", reasons: [] };
}
