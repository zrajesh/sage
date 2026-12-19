import { describe, expect, it } from "vitest";
import type { TaskItem } from "@/contracts/tasks";
import { groupTasks } from "./group";

const TODAY = "2027-03-10";

function task(overrides: Partial<TaskItem>): TaskItem {
  return {
    id: crypto.randomUUID(),
    title: "Task",
    description: "",
    status: "planned",
    priority: "medium",
    projectId: null,
    projectName: null,
    parentId: null,
    scheduledOn: null,
    dueDate: null,
    isOverdue: false,
    openDependencies: 0,
    subtasks: { total: 0, completed: 0 },
    completedAt: null,
    createdAt: "2027-03-01T09:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

describe("groupTasks by due date", () => {
  it("puts overdue first, dated groups in order and undated last", () => {
    const items = [
      task({ title: "none" }),
      task({ title: "later", dueDate: "2027-03-20" }),
      task({ title: "late", dueDate: "2027-03-01", isOverdue: true }),
      task({ title: "today", dueDate: TODAY }),
    ];
    const groups = groupTasks(items, { by: "due", view: "inbox", today: TODAY });
    expect(groups.map(({ label }) => label)).toEqual([
      "Overdue",
      "Today",
      expect.stringContaining("2027"),
      "No due date",
    ]);
  });

  it("words date headings with the caller's formatter (the date as written before hydration)", () => {
    const items = [task({ dueDate: "2027-03-20" })];
    const asWritten = (isoDate: string) => isoDate;
    const groups = groupTasks(items, {
      by: "due",
      view: "inbox",
      today: TODAY,
      dayLabel: asWritten,
    });
    expect(groups.map(({ label }) => label)).toEqual(["2027-03-20"]);
  });

  it("adds inline with the group's date and the view's status, never to Overdue", () => {
    const items = [task({ dueDate: "2027-03-01", isOverdue: true }), task({ dueDate: TODAY })];
    const [overdue, today] = groupTasks(items, { by: "due", view: "today", today: TODAY });
    expect(overdue?.addDefaults).toBeUndefined();
    expect(today?.addDefaults).toEqual({ status: "planned", dueDate: TODAY });
  });

  it("offers an empty Today group in the Today view", () => {
    const groups = groupTasks([], { by: "due", view: "today", today: TODAY });
    expect(groups).toHaveLength(1);
    expect(groups[0]?.label).toBe("Today");
  });

  it("files a task started earlier but not yet due under Today", () => {
    const groups = groupTasks([task({ scheduledOn: "2027-03-02" })], {
      by: "due",
      view: "today",
      today: TODAY,
    });
    expect(groups[0]?.key).toBe(TODAY);
  });

  it("offers no inline add where a task without a date would vanish", () => {
    const groups = groupTasks([task({})], { by: "due", view: "upcoming", today: TODAY });
    expect(groups[0]?.addDefaults).toBeUndefined();
    const inbox = groupTasks([task({})], { by: "due", view: "inbox", today: TODAY });
    expect(inbox[0]?.addDefaults).toEqual({ status: "inbox", dueDate: null });
  });

  it("offers no inline add in the Completed view", () => {
    const groups = groupTasks([task({ status: "completed" })], {
      by: "due",
      view: "completed",
      today: TODAY,
    });
    expect(groups[0]?.addDefaults).toBeUndefined();
  });
});

describe("groupTasks by project", () => {
  it("names each project, puts tasks without one last and adds to the group's project", () => {
    const projectId = crypto.randomUUID();
    const items = [task({}), task({ projectId, projectName: "Garden" })];
    const groups = groupTasks(items, { by: "project", view: "in_progress", today: TODAY });
    expect(groups.map(({ label }) => label)).toEqual(["Garden", "No project"]);
    expect(groups[0]?.addDefaults).toEqual({ status: "in_progress", projectId });
    expect(groups[1]?.addDefaults).toEqual({ status: "in_progress", projectId: null });
  });
});
