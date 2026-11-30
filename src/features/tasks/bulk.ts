/**
 * Bulk change helpers for the Tasks screen (design 04, section 6 bulk bar). Responsibility: the
 * owner-facing outcome text and the changes that undo a bulk edit, grouped by each task's earlier
 * value. Public: bulkOutcome, undoBodies, type EditChange.
 */
import type { BulkTaskBody, BulkTaskChange, TaskItem } from "@/contracts/tasks";

export type EditChange = Exclude<BulkTaskChange, { kind: "delete" }>;

const tasksWord = (count: number) => (count === 1 ? "1 task" : `${count.toLocaleString()} tasks`);

/** "3 tasks deleted", "1 task updated". */
export function bulkOutcome(change: BulkTaskChange, count: number): string {
  return `${tasksWord(count)} ${change.kind === "delete" ? "deleted" : "updated"}`;
}

function earlierChange(change: EditChange, task: TaskItem): EditChange {
  const { kind } = change;
  const { status, dueDate, projectId } = task;
  switch (kind) {
    case "status":
      return { kind, status };
    case "due_date":
      return { kind, dueDate };
    case "project":
      return { kind, projectId };
    default: {
      const unknown: never = kind;
      return unknown;
    }
  }
}

/**
 * The bulk changes that put each task back as it was before `change`: one per earlier value, so
 * tasks that were "inbox" and "planned" return to their own status. Tasks the change left as they
 * were are not touched.
 */
export function undoBodies(tasks: readonly TaskItem[], change: EditChange): BulkTaskBody[] {
  const groups = new Map<string, { change: EditChange; ids: string[] }>();
  const target = JSON.stringify(change);
  for (const task of tasks) {
    const earlier = earlierChange(change, task);
    const key = JSON.stringify(earlier);
    if (key === target) continue;
    const group = groups.get(key) ?? { change: earlier, ids: [] };
    group.ids.push(task.id);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ change: earlier, ids }) => ({ ids, change: earlier }));
}
