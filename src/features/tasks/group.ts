/**
 * Grouping for the task list (design 04, section 6). Pure: tasks are grouped by due date or by
 * project, in the order the server sent them, and each group says what a task added inline to it
 * gets (its due date or its project), so a new task lands in the group where it was typed.
 */
import type { CreateTaskBody, TaskItem, TaskListView } from "@/contracts/tasks";
import { formatDay } from "@/features/projects/format";

export type GroupBy = "due" | "project";

export type TaskGroup = {
  key: string;
  label: string;
  items: TaskItem[];
  /** Fields for a task added inline to this group; undefined where inline adding makes no sense. */
  addDefaults: Partial<CreateTaskBody> | undefined;
};

/** The status a new task starts in for each view, so it shows up where it was added. */
const VIEW_STATUS: Record<TaskListView, CreateTaskBody["status"] | undefined> = {
  inbox: "inbox",
  today: "planned",
  upcoming: "planned",
  in_progress: "in_progress",
  completed: undefined,
  open: "planned",
};

/** Views that only show dated tasks: a task added without a date would vanish from them. */
const DATED_VIEWS: ReadonlySet<TaskListView> = new Set(["today", "upcoming"]);

function dueKey(task: TaskItem, today: string): string {
  const { dueDate, scheduledOn, isOverdue } = task;
  if (isOverdue) return "overdue";
  const date = dueDate ?? scheduledOn;
  if (date === null) return "none";
  // Started earlier but not due yet: it is on today's list.
  return date < today ? today : date;
}

function dueLabel(key: string, context: { today: string; dayLabel: (isoDate: string) => string }) {
  const { today, dayLabel } = context;
  if (key === "overdue") return "Overdue";
  if (key === "none") return "No due date";
  if (key === today) return "Today";
  return dayLabel(key);
}

function collect(items: readonly TaskItem[], keyOf: (task: TaskItem) => string) {
  const groups = new Map<string, TaskItem[]>();
  for (const task of items) {
    const key = keyOf(task);
    groups.set(key, [...(groups.get(key) ?? []), task]);
  }
  return groups;
}

/**
 * Groups for one view. Overdue comes first and "No due date" last; projects keep the server
 * order with tasks without a project last. The Today view always offers a Today group to add to.
 */
export function groupTasks(
  items: readonly TaskItem[],
  options: {
    by: GroupBy;
    view: TaskListView;
    today: string;
    /** Wording of a due date heading; the browser-locale date unless the caller is not hydrated. */
    dayLabel?: (isoDate: string) => string;
  },
): TaskGroup[] {
  const { by, view, today, dayLabel = formatDay } = options;
  const status = VIEW_STATUS[view];
  const base = status === undefined ? undefined : { status };
  if (by === "project") {
    const groups = collect(items, ({ projectId }) => projectId ?? "none");
    const keys = [...groups.keys()].sort((a, b) => Number(a === "none") - Number(b === "none"));
    return keys.map((key) => {
      const tasks = groups.get(key) ?? [];
      const projectName = tasks[0]?.projectName ?? null;
      return {
        key,
        label: key === "none" ? "No project" : (projectName ?? "Project"),
        items: tasks,
        addDefaults:
          base === undefined ? undefined : { ...base, projectId: key === "none" ? null : key },
      };
    });
  }
  const groups = collect(items, (task) => dueKey(task, today));
  if (view === "today" && !groups.has(today)) groups.set(today, []);
  const rank = (key: string) => (key === "overdue" ? "0" : key === "none" ? "9" : `1${key}`);
  const keys = [...groups.keys()].sort((a, b) => rank(a).localeCompare(rank(b)));
  return keys.map((key) => ({
    key,
    label: dueLabel(key, { today, dayLabel }),
    items: groups.get(key) ?? [],
    addDefaults:
      base === undefined || key === "overdue" || (key === "none" && DATED_VIEWS.has(view))
        ? undefined
        : { ...base, dueDate: key === "none" ? null : key },
  }));
}
