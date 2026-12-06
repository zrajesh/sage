/**
 * Weekly review composition (BRF-2, BRF-3, ADR-073). Responsibility: turn one week's completed and
 * slipped tasks, project movement and next week's open work into the stored review. Pure: the
 * caller reads only that week's records. Public: composeWeekly, type WeeklyInput.
 */
import {
  byPriorityThenDue,
  plural,
  projectItem,
  section,
  taskItem,
  type BriefingContent,
  type ProjectInput,
  type TaskInput,
} from "./items";

export type WeeklyInput = {
  /** Owner-local dates of the week, inclusive. */
  from: string;
  to: string;
  completed: readonly TaskInput[];
  /** Open tasks whose due date fell in the week and has passed. */
  slipped: readonly TaskInput[];
  projects: readonly ProjectInput[];
  /** Open tasks due in the next seven days or without a date but high priority. */
  next: readonly TaskInput[];
};

const FOCUS_LIMIT = 3;

function byMovement(a: ProjectInput, b: ProjectInput): number {
  const { completed: first, name: firstName } = a;
  const { completed: second, name: secondName } = b;
  return second - first || firstName.localeCompare(secondName);
}

export function composeWeekly(input: WeeklyInput): BriefingContent {
  const { from, to, completed, slipped, projects, next } = input;
  const done = [...completed].sort((a, b) =>
    (a.completedOn ?? "").localeCompare(b.completedOn ?? ""),
  );
  const late = [...slipped].sort(byPriorityThenDue);
  const upcoming = [...next].sort(byPriorityThenDue);
  const moved = projects
    .filter(({ completed: count, added }) => count + added > 0)
    .sort(byMovement);
  const priorities = section(
    { id: "next", title: "Priorities for next week", empty: "Nothing is due next week." },
    upcoming.map((task) =>
      taskItem(task, task.dueDate === null ? "No due date" : `Due ${task.dueDate}`),
    ),
  );
  const sections = [
    section(
      { id: "completed", title: "Completed", empty: "No tasks were completed this week." },
      done.map((task) => taskItem(task, `Done ${task.completedOn ?? ""}`.trim())),
    ),
    section(
      { id: "slipped", title: "Slipped", empty: "Nothing slipped this week." },
      late.map((task) => taskItem(task, `Was due ${task.dueDate ?? ""}`.trim())),
    ),
    section(
      { id: "projects", title: "Project movement", empty: "No project moved this week." },
      moved.map(projectItem),
    ),
    priorities,
  ];
  const parts = [
    `you finished ${plural(done.length, "task")}`,
    `${String(late.length)} slipped`,
    `${plural(moved.length, "project")} moved`,
  ];
  const summary = `From ${from} to ${to} ${parts.join(", ")}.`;
  const focus = priorities.items.slice(0, FOCUS_LIMIT);
  return { kind: "weekly", from, to, summary, sections, focus, unavailable: [] };
}
