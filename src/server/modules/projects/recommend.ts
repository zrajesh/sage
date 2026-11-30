/**
 * Next recommended action (PRJ-4, design 04 section 8 Overview). Responsibility: pick the single
 * most useful next step from stored records, naming the record it comes from. Written by code like
 * the status report (ADR-029), so it never invents work. Public: nextAction.
 * Order: a project that is not active; an overdue milestone; a severe risk with no mitigation; no
 * milestones; no recent activity; no objective; the next open milestone; all milestones done.
 */
import type { ProjectDetail, ReportLine } from "@/contracts/projects";
import { STALE_DAYS } from "./health";

/** Only what the rule reads, so the detail screen and the Home overview can both call it. */
type Records = Pick<ProjectDetail, "project" | "milestones" | "risks">;
type Milestone = Records["milestones"][number];

const DAY_MS = 86_400_000;

/** Open milestones, earliest due first, undated last. */
function openMilestones(milestones: Milestone[]): Milestone[] {
  return milestones
    .filter(({ completedAt }) => completedAt === null)
    .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
}

function inactive(records: Records): ReportLine | undefined {
  const { project } = records;
  const { id, status } = project;
  const source = { kind: "project", id } as const;
  if (status === "paused") {
    return { text: "The project is paused. Resume it when you are ready to work on it.", source };
  }
  if (status === "completed" || status === "archived") {
    return { text: `The project is ${status}. Nothing more is needed.`, source };
  }
  return undefined;
}

function urgent(records: Records, today: string): ReportLine | undefined {
  const { milestones, risks } = records;
  const [overdue] = openMilestones(milestones).filter(
    ({ dueDate }) => dueDate !== null && dueDate < today,
  );
  if (overdue !== undefined) {
    const { id, title, dueDate } = overdue;
    return {
      text: `Finish or reschedule "${title}": it was due ${dueDate ?? ""}.`,
      source: { kind: "milestone", id },
    };
  }
  const unmitigated = risks.find(
    ({ status, impact, mitigation }) =>
      status === "open" && impact === "high" && mitigation.trim() === "",
  );
  if (unmitigated !== undefined) {
    const { id, title } = unmitigated;
    return {
      text: `Plan a mitigation for the high-impact risk "${title}".`,
      source: { kind: "risk", id },
    };
  }
  return undefined;
}

function upkeep(records: Records, now: Date): ReportLine | undefined {
  const { project, milestones } = records;
  const { id, lastActivityAt, objective } = project;
  const source = { kind: "project", id } as const;
  if (milestones.length === 0) {
    return { text: "Add a first milestone so progress can be tracked.", source };
  }
  const idleDays = Math.floor((now.getTime() - Date.parse(lastActivityAt)) / DAY_MS);
  if (idleDays >= STALE_DAYS) {
    return {
      text: `Nothing has happened for ${String(idleDays)} days. Review the plan or pause the project.`,
      source,
    };
  }
  if (objective.trim() === "") {
    return { text: "Write the objective, so progress can be judged against it.", source };
  }
  return undefined;
}

function progress(records: Records): ReportLine {
  const { project, milestones } = records;
  const [next] = openMilestones(milestones);
  if (next === undefined) {
    return {
      text: "All milestones are complete. Mark the project completed or add the next milestone.",
      source: { kind: "project", id: project.id },
    };
  }
  const { id, title, dueDate } = next;
  return {
    text: dueDate === null ? `Work on "${title}".` : `Work on "${title}", due ${dueDate}.`,
    source: { kind: "milestone", id },
  };
}

/** `today` is the owner's local date (YYYY-MM-DD), as for health. */
export function nextAction(records: Records, clock: { today: string; now: Date }): ReportLine {
  const { today, now } = clock;
  return inactive(records) ?? urgent(records, today) ?? upkeep(records, now) ?? progress(records);
}
