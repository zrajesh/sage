import { describe, expect, it } from "vitest";
import type { ProjectDetail } from "@/contracts/projects";
import { buildStatusReport, reportFileName, reportMarkdown } from "./report";

const now = new Date("2026-12-10T12:00:00Z");
const clock = { now, timeZone: "UTC", moreActivity: 0 };
const PROJECT_ID = "00000000-0000-4000-8000-000000000001";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const empty: ProjectDetail = {
  project: {
    id: PROJECT_ID,
    name: "Website",
    description: "",
    objective: "",
    status: "active",
    priority: "medium",
    startDate: null,
    targetDate: null,
    health: { level: "stale", reasons: ["No activity for 20 days."] },
    milestones: { total: 0, completed: 0, nextDueDate: null },
    openTaskCount: 0,
    lastActivityAt: "2026-11-20T12:00:00.000Z",
    createdAt: "2026-11-01T12:00:00.000Z",
    version: 1,
  },
  milestones: [],
  decisions: [],
  risks: [],
  activity: [
    {
      id: id(9),
      kind: "project_created",
      summary: "Created.",
      createdAt: "2026-11-01T12:00:00.000Z",
    },
  ],
  recommendation: {
    text: "Add a first milestone so progress can be tracked.",
    source: { kind: "project", id: PROJECT_ID },
  },
};

const allLines = (detail: ProjectDetail) =>
  buildStatusReport(detail, clock).sections.flatMap(({ lines }) => lines);

const busy: ProjectDetail = {
  ...empty,
  milestones: [
    { id: id(1), title: "Beta", dueDate: "2026-12-20", completedAt: null },
    { id: id(2), title: "Alpha", dueDate: null, completedAt: "2026-12-01T09:00:00.000Z" },
  ],
  decisions: [
    {
      id: id(3),
      decidedOn: "2026-12-08",
      decision: "Use Postgres",
      reason: "",
      alternatives: "",
    },
    {
      id: id(4),
      decidedOn: "2026-11-01",
      decision: "Old choice",
      reason: "",
      alternatives: "",
    },
  ],
  risks: [
    {
      id: id(5),
      title: "Late copy",
      likelihood: "high",
      impact: "low",
      mitigation: "",
      status: "open",
    },
    {
      id: id(6),
      title: "Gone",
      likelihood: "low",
      impact: "low",
      mitigation: "",
      status: "closed",
    },
  ],
  activity: [
    {
      id: id(7),
      kind: "decision_recorded",
      summary: "Decision recorded.",
      createdAt: "2026-12-08T10:00:00.000Z",
    },
    ...empty.activity,
  ],
};

describe("status report", () => {
  it("says there was no activity when nothing happened in the period", () => {
    const report = buildStatusReport(empty, clock);
    const activity = report.sections.find(({ title }) => title === "Recent activity");
    expect(activity?.lines).toEqual([
      {
        text: "There was no activity in the last 7 days.",
        source: { kind: "project", id: PROJECT_ID },
      },
    ]);
    expect(allLines(empty).map(({ text }) => text)).toContain("No milestones are set.");
  });

  it("states each record once, with that record as its source", () => {
    const lines = allLines(busy);
    expect(lines).toContainEqual({
      text: "Open: Beta, due 2026-12-20.",
      source: { kind: "milestone", id: id(1) },
    });
    expect(lines).toContainEqual({
      text: "Done: Alpha (completed 2026-12-01).",
      source: { kind: "milestone", id: id(2) },
    });
    expect(lines).toContainEqual({
      text: "2026-12-08: Use Postgres",
      source: { kind: "decision", id: id(3) },
    });
    expect(lines).toContainEqual({
      text: "2026-12-08: Decision recorded.",
      source: { kind: "activity", id: id(7) },
    });
    expect(lines).toContainEqual({
      text: "Late copy (likelihood high, impact low).",
      source: { kind: "risk", id: id(5) },
    });
    const sourced = new Set(lines.map(({ source }) => source.id));
    // Outside the period or closed: not reported.
    expect(sourced.has(id(4))).toBe(false);
    expect(sourced.has(id(6))).toBe(false);
    expect(sourced.has(id(9))).toBe(false);
  });

  it("reports status, health and its reasons from the project record", () => {
    const [status] = buildStatusReport(empty, clock).sections;
    expect(status?.lines.map(({ text }) => text)).toEqual([
      "The project is active and stale.",
      "No activity for 20 days.",
    ]);
  });
});

describe("the report as a document", () => {
  it("writes a Markdown heading per section and a dated file name", () => {
    const report = buildStatusReport(empty, clock);
    const markdown = reportMarkdown(report);
    expect(markdown.startsWith("# Status report: Website (2026-12-10)\n\n## ")).toBe(true);
    for (const { title, lines } of report.sections) {
      expect(markdown).toContain(
        `## ${title}\n\n${lines.map(({ text }) => `- ${text}`).join("\n")}`,
      );
    }
    expect(reportFileName(report)).toBe("Status report 2026-12-10.md");
  });
});

describe("the owner's dates", () => {
  it("dates the report and its activity in the owner's time zone, not UTC", () => {
    // 22:30 UTC on 10 December is already 11 December in Auckland.
    const late = new Date("2026-12-10T22:30:00Z");
    const detail: ProjectDetail = {
      ...empty,
      activity: [
        { id: id(7), kind: "note", summary: "Late change.", createdAt: "2026-12-10T22:00:00.000Z" },
      ],
    };
    const report = buildStatusReport(detail, {
      now: late,
      timeZone: "Pacific/Auckland",
      moreActivity: 0,
    });
    const { day, sections } = report;
    expect(day).toBe("2026-12-11");
    expect(reportFileName(report)).toBe("Status report 2026-12-11.md");
    const lines = sections.flatMap(({ lines: sectionLines }) => sectionLines);
    expect(lines.map(({ text }) => text)).toContain("2026-12-11: Late change.");
  });

  it("says how many changes of the period it left out", () => {
    const report = buildStatusReport(busy, { ...clock, moreActivity: 3 });
    const activity = report.sections.find(({ title }) => title === "Recent activity");
    expect(activity?.lines.at(-1)).toEqual({
      text: "3 earlier changes in the period are not listed.",
      source: { kind: "project", id: PROJECT_ID },
    });
  });
});
