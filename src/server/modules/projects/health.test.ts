import { describe, expect, it } from "vitest";
import { projectHealth, type HealthInput } from "./health";

const now = new Date("2026-12-10T12:00:00Z");
const clock = { today: "2026-12-10", now };
const base: HealthInput = {
  status: "active",
  targetDate: null,
  lastActivityAt: new Date("2026-12-09T12:00:00Z"),
  milestones: [],
  risks: [],
};
const milestone = (dueDate: string | null, completedAt: Date | null = null) => ({
  title: "Beta",
  dueDate,
  completedAt,
});

describe("project health", () => {
  it("is on track with recent activity and nothing due", () => {
    expect(projectHealth(base, clock)).toEqual({ level: "on_track", reasons: [] });
  });

  it("is inactive when paused, completed or archived, whatever the dates say", () => {
    for (const status of ["paused", "completed", "archived"]) {
      const input = { ...base, status, targetDate: "2026-01-01" };
      expect(projectHealth(input, clock).level).toBe("inactive");
    }
  });

  it("is off track for an overdue open milestone or a passed target date, with reasons", () => {
    const overdue = projectHealth({ ...base, milestones: [milestone("2026-12-09")] }, clock);
    expect(overdue).toEqual({
      level: "off_track",
      reasons: ['Milestone "Beta" was due 2026-12-09.'],
    });
    const late = projectHealth({ ...base, targetDate: "2026-12-01" }, clock);
    expect(late.reasons).toEqual(["The target date 2026-12-01 has passed."]);
  });

  it("ignores completed milestones and counts a milestone due today as soon, not overdue", () => {
    const done = {
      ...base,
      milestones: [milestone("2026-12-01", new Date("2026-11-30T00:00:00Z"))],
    };
    expect(projectHealth(done, clock).level).toBe("on_track");
    const today = projectHealth({ ...base, milestones: [milestone("2026-12-10")] }, clock);
    expect(today.level).toBe("at_risk");
    const later = projectHealth({ ...base, milestones: [milestone("2026-12-18")] }, clock);
    expect(later.level).toBe("on_track");
  });

  it("is at risk for an open risk that is high in likelihood and impact", () => {
    const risks = [
      { title: "Vendor delay", likelihood: "high", impact: "high", status: "open" },
      { title: "Minor", likelihood: "high", impact: "low", status: "open" },
      { title: "Closed", likelihood: "high", impact: "high", status: "closed" },
    ];
    expect(projectHealth({ ...base, risks }, clock)).toEqual({
      level: "at_risk",
      reasons: ["Open risk: Vendor delay."],
    });
  });

  it("is stale after 14 days without activity", () => {
    const idle = { ...base, lastActivityAt: new Date("2026-11-26T12:00:00Z") };
    expect(projectHealth(idle, clock)).toEqual({
      level: "stale",
      reasons: ["No activity for 14 days."],
    });
    const recent = { ...base, lastActivityAt: new Date("2026-11-27T13:00:00Z") };
    expect(projectHealth(recent, clock).level).toBe("on_track");
  });

  it("is not stale while its tasks are being worked on", () => {
    const idle = { ...base, lastActivityAt: new Date("2026-11-01T12:00:00Z") };
    const busy = { ...idle, lastTaskActivityAt: new Date("2026-12-08T09:00:00Z") };
    expect(projectHealth(busy, clock).level).toBe("on_track");
    const quiet = { ...idle, lastTaskActivityAt: new Date("2026-11-20T09:00:00Z") };
    expect(projectHealth(quiet, clock)).toEqual({
      level: "stale",
      reasons: ["No activity for 20 days."],
    });
  });

  it("is at risk while a task is blocked, naming the task", () => {
    expect(projectHealth({ ...base, blockedTasks: ["Get the API key"] }, clock)).toEqual({
      level: "at_risk",
      reasons: ['Task "Get the API key" is blocked.'],
    });
  });

  it("is at risk while a high-priority task waits for a low-priority one, naming both", () => {
    const priorityConflicts = [{ task: "Ship it", waitsOn: "Tidy the docs" }];
    expect(projectHealth({ ...base, priorityConflicts }, clock)).toEqual({
      level: "at_risk",
      reasons: ['High-priority task "Ship it" waits for low-priority task "Tidy the docs".'],
    });
  });
});
