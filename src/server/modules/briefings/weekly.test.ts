import { describe, expect, it } from "vitest";
import type { TaskInput } from "./items";
import { composeWeekly } from "./weekly";

function task(id: string, overrides: Partial<TaskInput> = {}): TaskInput {
  return { id, title: `Task ${id}`, priority: "medium", dueDate: null, ...overrides };
}

describe("composeWeekly", () => {
  it("contains only the given week's activity, with next week's priorities as focus", () => {
    const { sections, focus, summary } = composeWeekly({
      from: "2026-11-30",
      to: "2026-12-06",
      completed: [task("done", { completedOn: "2026-12-02" })],
      slipped: [task("late", { dueDate: "2026-12-03" })],
      projects: [
        { id: "p1", name: "Launch", completed: 1, added: 0 },
        { id: "p2", name: "Idle", completed: 0, added: 0 },
      ],
      next: [
        task("n1", { dueDate: "2026-12-09" }),
        task("n2", { dueDate: "2026-12-08", priority: "high" }),
      ],
    });
    expect(sections.map(({ title }) => title)).toEqual([
      "Completed",
      "Slipped",
      "Project movement",
      "Priorities for next week",
    ]);
    expect(sections[0]?.items.map(({ detail }) => detail)).toEqual(["Done 2026-12-02"]);
    expect(sections[2]?.items.map(({ href }) => href)).toEqual(["/projects/p1"]);
    expect(focus.map(({ key }) => key)).toEqual(["tasks:n2", "tasks:n1"]);
    expect(summary).toBe(
      "From 2026-11-30 to 2026-12-06 you finished 1 task, 1 slipped, 1 project moved.",
    );
  });

  it("says plainly when the week was empty", () => {
    const empty = { from: "2026-11-30", to: "2026-12-06", completed: [], slipped: [] };
    const { sections } = composeWeekly({ ...empty, projects: [], next: [] });
    expect(sections.map(({ note }) => note)).toEqual([
      "No tasks were completed this week.",
      "Nothing slipped this week.",
      "No project moved this week.",
      "Nothing is due next week.",
    ]);
  });
});
