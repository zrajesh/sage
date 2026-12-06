/**
 * Daily briefing composition (BRF-1, BRF-3, BRF-4, ADR-073). Responsibility: turn what each source
 * returned into the stored briefing: sections in the design's order, a short summary, a suggested
 * focus chosen by fixed rules, and the sources that could not be read. Pure: the caller gathers the
 * sources first. Public: composeDaily, type DailyInput.
 */
import {
  byPriorityThenDue,
  eventItem,
  itemsOf,
  mailItem,
  plural,
  repoItem,
  runItem,
  section,
  taskItem,
  unavailableOf,
  type BriefingContent,
  type BriefingItem,
  type EventInput,
  type MailInput,
  type RepoInput,
  type RunInput,
  type Source,
  type SourceId,
  type TaskInput,
  type UnavailableSource,
} from "./items";

export type DailyInput = {
  /** The owner's local date. */
  date: string;
  events: Source<EventInput>;
  /** Open tasks due on the date or before it. */
  tasks: Source<TaskInput>;
  mail: Source<MailInput>;
  github: Source<RepoInput>;
  work: Source<RunInput>;
  /** Formats an event's start in the owner's time zone ("09:30"). */
  timeOf: (iso: string) => string;
};

const FOCUS_LIMIT = 3;
const LONG_WAIT_DAYS = 3;

function dueDetail({ dueDate, priority }: TaskInput, today: string): string {
  const overdue = dueDate !== null && dueDate < today;
  const when =
    dueDate === null ? "No due date" : overdue ? `Overdue since ${dueDate}` : "Due today";
  return priority === "high" ? `${when} · High priority` : when;
}

function isOverdue({ dueDate }: TaskInput, today: string): boolean {
  return dueDate !== null && dueDate < today;
}

/**
 * Suggested focus by fixed rules (ADR-073): overdue tasks, most important first; then high
 * priority tasks due today; then mail waiting several days; then failed checks; then other tasks
 * due today. At most three.
 */
function dailyFocus(input: DailyInput): BriefingItem[] {
  const { date, tasks, mail, github } = input;
  const sorted = [...itemsOf(tasks)].sort(byPriorityThenDue);
  const overdue = sorted.filter((task) => isOverdue(task, date));
  const today = sorted.filter(({ dueDate }) => dueDate === date);
  const waiting = itemsOf(mail)
    .filter(({ waitingDays }) => waitingDays >= LONG_WAIT_DAYS)
    .sort((a, b) => b.waitingDays - a.waitingDays);
  const failed = itemsOf(github).filter(({ kind }) => kind === "check_failed");
  const urgent = today.filter(({ priority }) => priority === "high");
  const rest = today.filter(({ priority }) => priority !== "high");
  const ranked = [
    ...overdue.map((task) => taskItem(task, dueDetail(task, date))),
    ...urgent.map((task) => taskItem(task, "Due today · High priority")),
    ...waiting.map(mailItem),
    ...failed.map(repoItem),
    ...rest.map((task) => taskItem(task, "Due today")),
  ];
  return ranked.slice(0, FOCUS_LIMIT);
}

function dailySummary(input: DailyInput, unavailable: UnavailableSource[]): string {
  const { date, events, tasks, mail, work } = input;
  const open = itemsOf(tasks);
  const overdue = open.filter((task) => isOverdue(task, date)).length;
  const runs = itemsOf(work).length;
  const parts = [
    events.status === "ok" ? plural(itemsOf(events).length, "event") : undefined,
    `${plural(open.length - overdue, "task")} due`,
    overdue > 0 ? `${String(overdue)} overdue` : undefined,
    mail.status === "ok"
      ? `${plural(itemsOf(mail).length, "message")} waiting for a reply`
      : undefined,
    runs > 0 ? `${plural(runs, "run")} in progress` : undefined,
  ].filter((part): part is string => part !== undefined);
  return [`Today: ${parts.join(", ")}.`, ...unavailable.map(({ message }) => message)].join(" ");
}

type SectionPlan = {
  id: SourceId;
  title: string;
  empty: string;
  result: Source<unknown>;
  items: BriefingItem[];
};

export function composeDaily(input: DailyInput): BriefingContent {
  const { date, timeOf, events, tasks, mail, github, work } = input;
  const sortedTasks = [...itemsOf(tasks)].sort(byPriorityThenDue);
  const sortedEvents = [...itemsOf(events)].sort((a, b) => a.start.localeCompare(b.start));
  const plans: SectionPlan[] = [
    {
      ...{ id: "calendar", title: "Today's schedule", empty: "Nothing on the calendar today." },
      ...{ result: events, items: sortedEvents.map((event) => eventItem(event, timeOf)) },
    },
    {
      ...{ id: "tasks", title: "Due and overdue", empty: "Nothing due today.", result: tasks },
      items: sortedTasks.map((task) => taskItem(task, dueDetail(task, date))),
    },
    {
      ...{ id: "mail", title: "Needs a reply", empty: "No mail is waiting for a reply." },
      ...{ result: mail, items: itemsOf(mail).map(mailItem) },
    },
    {
      ...{ id: "github", title: "Repository activity", result: github },
      ...{
        empty: "No new activity in your chosen repositories.",
        items: itemsOf(github).map(repoItem),
      },
    },
    {
      ...{ id: "work", title: "Running work", empty: "Nothing is running.", result: work },
      items: itemsOf(work).map(runItem),
    },
  ];
  const unavailable: UnavailableSource[] = [];
  const sections = plans.map(({ id, title, empty, result, items }) => {
    const missing = unavailableOf(id, result);
    if (missing !== undefined) {
      unavailable.push(missing);
    }
    return section({ id, title, empty, missing }, items);
  });
  const focus = dailyFocus(input);
  const summary = dailySummary(input, unavailable);
  return { kind: "daily", from: date, to: date, summary, sections, focus, unavailable };
}
