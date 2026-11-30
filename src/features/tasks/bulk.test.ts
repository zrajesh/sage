import { describe, expect, it } from "vitest";
import type { TaskItem } from "@/contracts/tasks";
import { bulkOutcome, undoBodies } from "./bulk";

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

describe("bulkOutcome", () => {
  it("names the count and what happened, singular and plural", () => {
    expect(bulkOutcome({ kind: "delete" }, 1)).toBe("1 task deleted");
    expect(bulkOutcome({ kind: "status", status: "completed" }, 3)).toBe("3 tasks updated");
    expect(bulkOutcome({ kind: "due_date", dueDate: null }, 1200)).toBe("1,200 tasks updated");
  });
});

describe("undoBodies", () => {
  it("returns each task to its own earlier status, one change per earlier value", () => {
    const inbox = [task({ status: "inbox" }), task({ status: "inbox" })];
    const planned = task({ status: "planned" });
    const bodies = undoBodies([...inbox, planned], { kind: "status", status: "completed" });
    expect(bodies).toEqual([
      { ids: inbox.map(({ id }) => id), change: { kind: "status", status: "inbox" } },
      { ids: [planned.id], change: { kind: "status", status: "planned" } },
    ]);
  });

  it("restores earlier due dates and clears dates that were empty", () => {
    const dated = task({ dueDate: "2027-03-12" });
    const undated = task({});
    const bodies = undoBodies([dated, undated], { kind: "due_date", dueDate: "2027-04-01" });
    expect(bodies).toEqual([
      { ids: [dated.id], change: { kind: "due_date", dueDate: "2027-03-12" } },
      { ids: [undated.id], change: { kind: "due_date", dueDate: null } },
    ]);
  });

  it("leaves out tasks the change did not alter", () => {
    const projectId = crypto.randomUUID();
    const already = task({ projectId });
    const moved = task({});
    expect(undoBodies([already, moved], { kind: "project", projectId })).toEqual([
      { ids: [moved.id], change: { kind: "project", projectId: null } },
    ]);
    expect(undoBodies([already], { kind: "project", projectId })).toEqual([]);
  });
});
