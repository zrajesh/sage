/**
 * Project status report (PRJ-4, design 04 section 8). Responsibility: turn one project's stored
 * records into report lines, each naming the record it states, so nothing in the report is
 * invented. Written by code, not a model (ADR-029). Public: buildStatusReport, reportMarkdown,
 * reportFileName, REPORT_PERIOD_DAYS, REPORT_ACTIVITY_LIMIT, type ReportClock.
 * With no activity in the period the report says so. Dates are the owner's, in their time zone;
 * `detail.activity` must hold the period's activity (up to REPORT_ACTIVITY_LIMIT rows, newest
 * first), not just the latest rows the project screen shows.
 */
import type { ProjectDetail, ReportLine, StatusReport } from "@/contracts/projects";

export const REPORT_PERIOD_DAYS = 7;
/** Most activity rows one report lists; a report with more says how many it left out. */
export const REPORT_ACTIVITY_LIMIT = 200;
const DAY_MS = 86_400_000;

export type ReportClock = {
  now: Date;
  /** The owner's IANA time zone. */
  timeZone: string;
  /** Activity rows in the period beyond those in `detail.activity`. */
  moreActivity: number;
};

/** The calendar date (YYYY-MM-DD) of an instant in a time zone. */
function dayIn(instant: Date | string, timeZone: string): string {
  // en-CA writes dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(instant));
}

const HEALTH_WORDS: Record<ProjectDetail["project"]["health"]["level"], string> = {
  on_track: "on track",
  at_risk: "at risk",
  off_track: "off track",
  stale: "stale",
  inactive: "inactive",
};

type Section = StatusReport["sections"][number];

function statusSection(detail: ProjectDetail): Section {
  const { project } = detail;
  const { id, status, objective, health } = project;
  const { level, reasons } = health;
  const source = { kind: "project", id } as const;
  const lines: ReportLine[] = [
    { text: `The project is ${status} and ${HEALTH_WORDS[level]}.`, source },
    ...reasons.map((reason) => ({ text: reason, source })),
  ];
  if (objective !== "") lines.unshift({ text: `Objective: ${objective}`, source });
  return { title: "Status", lines };
}

function milestoneSection(detail: ProjectDetail, timeZone: string): Section {
  const { milestones, project } = detail;
  const { id: projectId } = project;
  if (milestones.length === 0) {
    return {
      title: "Milestones",
      lines: [{ text: "No milestones are set.", source: { kind: "project", id: projectId } }],
    };
  }
  const lines = milestones.map(({ id, title, dueDate, completedAt }): ReportLine => {
    const source = { kind: "milestone", id } as const;
    if (completedAt !== null) {
      return { text: `Done: ${title} (completed ${dayIn(completedAt, timeZone)}).`, source };
    }
    return { text: `Open: ${title}${dueDate === null ? "" : `, due ${dueDate}`}.`, source };
  });
  return { title: "Milestones", lines };
}

function recentActivityLines(detail: ProjectDetail, clock: ReportClock): ReportLine[] {
  const { activity, project } = detail;
  const { now, timeZone, moreActivity } = clock;
  const since = new Date(now.getTime() - REPORT_PERIOD_DAYS * DAY_MS).toISOString();
  const lines: ReportLine[] = activity
    .filter(({ createdAt }) => createdAt >= since)
    .map(({ id, summary, createdAt }) => ({
      text: `${dayIn(createdAt, timeZone)}: ${summary}`,
      source: { kind: "activity", id } as const,
    }));
  if (moreActivity > 0) {
    lines.push({
      text: `${moreActivity} earlier changes in the period are not listed.`,
      source: { kind: "project", id: project.id },
    });
  }
  return lines;
}

function recentSections(detail: ProjectDetail, clock: ReportClock): Section[] {
  const { decisions, risks, project } = detail;
  const { id: projectId } = project;
  const { now, timeZone } = clock;
  const sinceDay = dayIn(new Date(now.getTime() - REPORT_PERIOD_DAYS * DAY_MS), timeZone);
  const recentDecisions = decisions
    .filter(({ decidedOn }) => decidedOn >= sinceDay)
    .map(({ id, decidedOn, decision }) => ({
      text: `${decidedOn}: ${decision}`,
      source: { kind: "decision", id } as const,
    }));
  const openRisks = risks
    .filter(({ status }) => status === "open")
    .map(({ id, title, likelihood, impact }) => ({
      text: `${title} (likelihood ${likelihood}, impact ${impact}).`,
      source: { kind: "risk", id } as const,
    }));
  const recentActivity = recentActivityLines(detail, clock);
  const none = (text: string) => [{ text, source: { kind: "project", id: projectId } as const }];
  const period = `the last ${REPORT_PERIOD_DAYS} days`;
  return [
    {
      title: "Recent activity",
      lines:
        recentActivity.length > 0 ? recentActivity : none(`There was no activity in ${period}.`),
    },
    {
      title: "Decisions",
      lines:
        recentDecisions.length > 0
          ? recentDecisions
          : none(`No decisions were recorded in ${period}.`),
    },
    {
      title: "Open risks",
      lines: openRisks.length > 0 ? openRisks : none("There are no open risks."),
    },
    { title: "Next recommended action", lines: [detail.recommendation] },
  ];
}

export function buildStatusReport(detail: ProjectDetail, clock: ReportClock): StatusReport {
  const { project } = detail;
  const { id, name } = project;
  const { now, timeZone } = clock;
  return {
    projectId: id,
    projectName: name,
    generatedAt: now.toISOString(),
    day: dayIn(now, timeZone),
    periodDays: REPORT_PERIOD_DAYS,
    sections: [
      statusSection(detail),
      milestoneSection(detail, timeZone),
      ...recentSections(detail, clock),
    ],
  };
}

/** The report as a Markdown document for the project's collection: a heading per section. */
export function reportMarkdown(report: StatusReport): string {
  const { projectName, sections } = report;
  const body = sections.map(
    ({ title, lines }) => `## ${title}\n\n${lines.map(({ text }) => `- ${text}`).join("\n")}`,
  );
  return [`# Status report: ${projectName} (${report.day})`, ...body].join("\n\n") + "\n";
}

export function reportFileName(report: StatusReport): string {
  return `Status report ${report.day}.md`;
}
