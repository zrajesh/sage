/**
 * Task reads for briefings and reviews (BRF-1, BRF-2, ADR-073). Responsibility: the owner's tasks
 * a briefing or a weekly review lists, each read narrowed to the period so a review holds only
 * that period's activity. Dates are owner-local; completion instants are turned into owner-local
 * dates with the owner's time zone. Public: dueTasks, pressingDueTasks, openTasksDueBy, completedTasks, countCompletedTasks,
 * slippedTasks, upcomingTasks,
 * projectMovement, type BriefingTask, type ProjectMovement. Takes a transaction from withOwner().
 */
import type { Tx } from "@/server/platform/db/tx";

export type BriefingTask = {
  id: string;
  title: string;
  priority: "low" | "medium" | "high";
  dueDate: string | null;
  completedOn: string | null;
};

export type ProjectMovement = { projectId: string; completed: number; added: number };

type Period = { from: string; to: string; timeZone: string };

/** Enough for a briefing section and its "more" note; the screen shows ten. */
const READ_LIMIT = 50;

const COLUMNS = `t.id, t.title, t.priority, t.due_date::text as "dueDate", null::text as "completedOn"`;
const OPEN = `t.status not in ('completed', 'cancelled', 'archived')`;

/** Open tasks due on the date or before it. */
export async function dueTasks(tx: Tx, date: string): Promise<BriefingTask[]> {
  return await tx<BriefingTask[]>`
    select ${tx.unsafe(COLUMNS)} from tasks t
    where ${tx.unsafe(OPEN)} and t.due_date <= ${date}::date
    order by t.due_date, t.id limit ${READ_LIMIT}`;
}

/**
 * The most pressing open tasks due on the date or before it: highest priority first, then the
 * longest overdue, so a long low-priority backlog cannot hide an urgent task.
 */
export async function pressingDueTasks(
  tx: Tx,
  input: { date: string; limit: number },
): Promise<BriefingTask[]> {
  const { date, limit } = input;
  return await tx<BriefingTask[]>`
    select ${tx.unsafe(COLUMNS)} from tasks t
    where ${tx.unsafe(OPEN)} and t.due_date <= ${date}::date
    order by case t.priority when 'high' then 0 when 'medium' then 1 else 2 end, t.due_date, t.id
    limit ${limit}`;
}

type DetectorTask = BriefingTask & { status: string; dueDate: string };

/**
 * Open tasks for the deadline detector (PRO-1), read in two parts so a long overdue backlog cannot
 * hide upcoming deadlines: overdue tasks (most recently due first) and tasks due from `today` to
 * `by`. `complete` is false when either part reached its limit, so the caller must not treat a
 * missing task as resolved.
 */
export async function openTasksDueBy(
  tx: Tx,
  input: { today: string; by: string },
): Promise<{ tasks: DetectorTask[]; complete: boolean }> {
  const { today, by } = input;
  const overdue = await tx<DetectorTask[]>`
    select ${tx.unsafe(COLUMNS)}, t.status from tasks t
    where ${tx.unsafe(OPEN)} and t.due_date < ${today}::date
    order by t.due_date desc, t.id limit ${READ_LIMIT}`;
  const upcoming = await tx<DetectorTask[]>`
    select ${tx.unsafe(COLUMNS)}, t.status from tasks t
    where ${tx.unsafe(OPEN)} and t.due_date between ${today}::date and ${by}::date
    order by t.due_date, t.id limit ${READ_LIMIT}`;
  return {
    tasks: [...overdue, ...upcoming],
    complete: overdue.length < READ_LIMIT && upcoming.length < READ_LIMIT,
  };
}

/** Tasks completed within the period, by the owner-local completion date. */
export async function completedTasks(tx: Tx, period: Period): Promise<BriefingTask[]> {
  const { from, to, timeZone } = period;
  return await tx<BriefingTask[]>`
    select t.id, t.title, t.priority, t.due_date::text as "dueDate",
      (t.completed_at at time zone ${timeZone})::date::text as "completedOn"
    from tasks t
    where t.status = 'completed'
      and (t.completed_at at time zone ${timeZone})::date between ${from}::date and ${to}::date
    order by t.completed_at, t.id limit ${READ_LIMIT}`;
}

/** How many tasks were completed on or after a local date (the monitoring screen's week count). */
export async function countCompletedTasks(
  tx: Tx,
  since: { from: string; timeZone: string },
): Promise<number> {
  const { from, timeZone } = since;
  const [row] = await tx<{ total: number }[]>`
    select count(*)::int as total from tasks t
    where t.status = 'completed'
      and (t.completed_at at time zone ${timeZone})::date >= ${from}::date`;
  return row?.total ?? 0;
}

/** Open tasks whose due date fell within the period and has passed by `today`. */
export async function slippedTasks(
  tx: Tx,
  input: { from: string; to: string; today: string },
): Promise<BriefingTask[]> {
  const { from, to, today } = input;
  return await tx<BriefingTask[]>`
    select ${tx.unsafe(COLUMNS)} from tasks t
    where ${tx.unsafe(OPEN)} and t.due_date between ${from}::date and ${to}::date
      and t.due_date < ${today}::date
    order by t.due_date, t.id limit ${READ_LIMIT}`;
}

/** Open tasks due in the period, or high priority without a date. */
export async function upcomingTasks(
  tx: Tx,
  input: { from: string; to: string },
): Promise<BriefingTask[]> {
  const { from, to } = input;
  return await tx<BriefingTask[]>`
    select ${tx.unsafe(COLUMNS)} from tasks t
    where ${tx.unsafe(OPEN)} and t.parent_id is null
      and (t.due_date between ${from}::date and ${to}::date
        or (t.due_date is null and t.priority = 'high'))
    order by t.due_date nulls last, t.id limit ${READ_LIMIT}`;
}

/** Per project: tasks completed and tasks added within the period; projects with neither are left out. */
export async function projectMovement(tx: Tx, period: Period): Promise<ProjectMovement[]> {
  const { from, to, timeZone } = period;
  return await tx<ProjectMovement[]>`
    select t.project_id as "projectId",
      count(*) filter (where t.status = 'completed'
        and (t.completed_at at time zone ${timeZone})::date
          between ${from}::date and ${to}::date)::int as completed,
      count(*) filter (where (t.created_at at time zone ${timeZone})::date
        between ${from}::date and ${to}::date)::int as added
    from tasks t
    where t.project_id is not null
    group by t.project_id
    having count(*) filter (where t.status = 'completed'
        and (t.completed_at at time zone ${timeZone})::date
          between ${from}::date and ${to}::date) > 0
      or count(*) filter (where (t.created_at at time zone ${timeZone})::date
        between ${from}::date and ${to}::date) > 0
    order by t.project_id limit ${READ_LIMIT}`;
}
