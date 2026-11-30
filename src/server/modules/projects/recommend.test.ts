import { describe, expect, it } from "vitest";
import type { ProjectDetail } from "@/contracts/projects";
import { nextAction } from "./recommend";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PROJECT = id(1);
const clock = { today: "2026-12-10", now: new Date("2026-12-10T12:00:00Z") };

type Records = Omit<ProjectDetail, "recommendation">;

function records(change: {
  status?: Records["project"]["status"];
  objective?: string;
  lastActivityAt?: string;
  milestones?: Records["milestones"];
  risks?: Records["risks"];
}): Records {
  const {
    status = "active",
    objective = "Ship it",
    lastActivityAt = "2026-12-09T12:00:00.000Z",
    milestones = [],
    risks = [],
  } = change;
  return {
    project: {
      id: PROJECT,
      name: "Website",
      description: "",
      objective,
      status,
      priority: "medium",
      startDate: null,
      targetDate: null,
      health: { level: "on_track", reasons: [] },
      milestones: { total: milestones.length, completed: 0, nextDueDate: null },
      openTaskCount: 0,
      lastActivityAt,
      createdAt: "2026-11-01T12:00:00.000Z",
      version: 1,
    },
    milestones,
    decisions: [],
    risks,
    activity: [],
  };
}

const milestone = (n: number, dueDate: string | null, isDone = false) => ({
  id: id(n),
  title: `Step ${String(n)}`,
  dueDate,
  completedAt: isDone ? "2026-12-01T00:00:00.000Z" : null,
});

const risk = (n: number, mitigation: string) => ({
  id: id(n),
  title: `Risk ${String(n)}`,
  likelihood: "low" as const,
  impact: "high" as const,
  mitigation,
  status: "open" as const,
});

describe("next recommended action", () => {
  it("asks to resume a paused project before anything else", () => {
    const line = nextAction(
      records({ status: "paused", milestones: [milestone(2, "2026-01-01")] }),
      clock,
    );
    expect(line).toEqual({
      text: "The project is paused. Resume it when you are ready to work on it.",
      source: { kind: "project", id: PROJECT },
    });
  });

  it("puts the earliest overdue milestone first, then an unmitigated high-impact risk", () => {
    const overdue = records({
      milestones: [milestone(3, "2026-12-08"), milestone(2, "2026-12-01"), milestone(4, null)],
      risks: [risk(5, "")],
    });
    expect(nextAction(overdue, clock)).toEqual({
      text: 'Finish or reschedule "Step 2": it was due 2026-12-01.',
      source: { kind: "milestone", id: id(2) },
    });
    const risky = records({ milestones: [milestone(3, "2026-12-20")], risks: [risk(5, "")] });
    expect(nextAction(risky, clock).source).toEqual({ kind: "risk", id: id(5) });
    const mitigated = records({
      milestones: [milestone(3, "2026-12-20")],
      risks: [risk(5, "Backup")],
    });
    expect(nextAction(mitigated, clock).text).toBe('Work on "Step 3", due 2026-12-20.');
  });

  it("asks for a first milestone, then flags 14 idle days, then a missing objective", () => {
    expect(nextAction(records({}), clock).text).toBe(
      "Add a first milestone so progress can be tracked.",
    );
    const idle = records({
      milestones: [milestone(2, null)],
      lastActivityAt: "2026-11-20T12:00:00.000Z",
    });
    expect(nextAction(idle, clock).text).toBe(
      "Nothing has happened for 20 days. Review the plan or pause the project.",
    );
    const aimless = records({ milestones: [milestone(2, null)], objective: " " });
    expect(nextAction(aimless, clock).text).toBe(
      "Write the objective, so progress can be judged against it.",
    );
  });

  it("names the next open milestone, or suggests closing when all are done", () => {
    expect(nextAction(records({ milestones: [milestone(2, null)] }), clock).text).toBe(
      'Work on "Step 2".',
    );
    const done = records({ milestones: [milestone(2, "2026-12-01", true)] });
    expect(nextAction(done, clock)).toEqual({
      text: "All milestones are complete. Mark the project completed or add the next milestone.",
      source: { kind: "project", id: PROJECT },
    });
  });
});
