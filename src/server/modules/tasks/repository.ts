/** Task persistence. Only this file queries task tables. Takes a withOwner() transaction. */
import type { TaskListView } from "@/contracts/tasks";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";

export type TaskRow = {
  id: string;
  project_id: string | null;
  parent_id: string | null;
  title: string;
  description: string;
  status: string;
  priority: string;
  scheduled_on: string | null;
  due_date: string | null;
  completed_at: Date | null;
  created_at: Date;
  version: number;
};

export type LinkRow = { id: string; title: string; status: string };
export type EntryRow = { id: string; text: string; kind: string; created_at: Date };

// Dates come back as text so a calendar date never shifts with the server's time zone.
const TASK_COLUMNS = `id, project_id, parent_id, title, description, status, priority,
  scheduled_on::text as scheduled_on, due_date::text as due_date, completed_at, created_at, version`;

/** Statuses that still need work; the others are finished or put away. */
export const OPEN_STATUSES = ["inbox", "planned", "in_progress", "blocked"] as const;

export type NewTask = {
  userId: string;
  projectId: string | null;
  parentId: string | null;
  title: string;
  description: string;
  status: string;
  priority: string;
  scheduledOn: string | null;
  dueDate: string | null;
};

export async function insertTask(tx: Tx, input: NewTask): Promise<string> {
  const { userId, projectId, parentId, title, description, status, priority } = input;
  const { scheduledOn, dueDate } = input;
  const id = uuidv7();
  await tx`
    insert into tasks (id, user_id, project_id, parent_id, title, description, status, priority,
      scheduled_on, due_date)
    values (${id}, ${userId}, ${projectId}, ${parentId}, ${title}, ${description}, ${status},
      ${priority}, ${scheduledOn}, ${dueDate})`;
  return id;
}

export async function findTask(tx: Tx, id: string): Promise<TaskRow | undefined> {
  const rows = await tx<TaskRow[]>`select ${tx.unsafe(TASK_COLUMNS)} from tasks where id = ${id}`;
  return rows[0];
}

/** Row lock so two edits of one task apply one after the other. */
export async function lockTask(tx: Tx, id: string): Promise<TaskRow | undefined> {
  const rows = await tx<TaskRow[]>`
    select ${tx.unsafe(TASK_COLUMNS)} from tasks where id = ${id} for update`;
  return rows[0];
}

const VIEW_ORDER: Record<TaskListView, string> = {
  inbox: "created_at desc, id desc",
  today: "due_date asc nulls last, created_at, id",
  // Planned tasks without a date come last (ascending order puts nulls last).
  upcoming: "coalesce(scheduled_on, due_date), created_at, id",
  in_progress: "due_date asc nulls last, created_at, id",
  completed: "completed_at desc, id desc",
  open: "due_date asc nulls last, created_at, id",
};

export function viewFilter(tx: Tx, input: { view: TaskListView; today: string }) {
  const { view, today } = input;
  const open = [...OPEN_STATUSES];
  switch (view) {
    case "inbox":
      return tx`status = 'inbox'`;
    case "today":
      return tx`status = any(${open}) and (due_date <= ${today} or scheduled_on <= ${today})`;
    case "upcoming":
      // Planned but undated tasks are listed here too, so planning one never hides it (ADR-032).
      return tx`status = any(${open})
        and not coalesce(due_date <= ${today} or scheduled_on <= ${today}, false)
        and (scheduled_on > ${today} or due_date > ${today}
          or (status = 'planned' and scheduled_on is null and due_date is null))`;
    case "in_progress":
      return tx`status = 'in_progress'`;
    case "completed":
      return tx`status = 'completed'`;
    case "open":
      return tx`status = any(${open})`;
    default: {
      const unknown: never = view;
      throw new Error(`Unknown task view: ${String(unknown)}`);
    }
  }
}

/** Top-level tasks in one view (TSK-5), computed against the owner's `today`. */
export async function listTasks(
  tx: Tx,
  input: {
    view: TaskListView;
    today: string;
    projectId: string | undefined;
    priority: string | undefined;
    search: string | undefined;
    limit: number;
  },
): Promise<TaskRow[]> {
  const { view, today, projectId = null, priority = null, search, limit } = input;
  const where = viewFilter(tx, { view, today });
  const order = VIEW_ORDER[view];
  // The words are matched literally: like-pattern characters in them are escaped.
  const pattern = search === undefined ? null : `%${search.replace(/[\\%_]/g, "\\$&")}%`;
  return await tx<TaskRow[]>`
    select ${tx.unsafe(TASK_COLUMNS)} from tasks
    where parent_id is null and ${where}
      and (${projectId}::uuid is null or project_id = ${projectId})
      and (${priority}::text is null or priority = ${priority})
      and (${pattern}::text is null or title ilike ${pattern})
    order by ${tx.unsafe(order)} limit ${limit}`;
}

export async function subtasksOf(tx: Tx, parentIds: string[]): Promise<TaskRow[]> {
  if (parentIds.length === 0) return [];
  return await tx<TaskRow[]>`
    select ${tx.unsafe(TASK_COLUMNS)} from tasks
    where parent_id = any(${parentIds}) order by created_at, id`;
}

/** For each task, how many of the tasks it depends on are still open. */
export async function openDependencyCounts(tx: Tx, ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await tx<{ task_id: string; count: number }[]>`
    select d.task_id, count(*)::int as count
    from task_dependencies d join tasks t on t.id = d.depends_on_id
    where d.task_id = any(${ids}) and t.status = any(${[...OPEN_STATUSES]})
    group by d.task_id`;
  return new Map(rows.map(({ task_id, count }) => [task_id, count]));
}

export type TaskChanges = Partial<{
  title: string;
  description: string;
  status: string;
  priority: string;
  project_id: string | null;
  scheduled_on: string | null;
  due_date: string | null;
  completed_at: Date | null;
}>;

export async function updateTask(
  tx: Tx,
  input: { id: string; changes: TaskChanges },
): Promise<void> {
  const { id, changes } = input;
  const columns = Object.keys(changes);
  if (columns.length === 0) return;
  await tx`
    update tasks set ${tx(changes, columns)}, version = version + 1, updated_at = now()
    where id = ${id}`;
}

/** Subtasks follow their parent's project. */
export async function moveSubtasks(
  tx: Tx,
  input: { parentId: string; projectId: string | null },
): Promise<void> {
  const { parentId, projectId } = input;
  await tx`
    update tasks set project_id = ${projectId}, version = version + 1, updated_at = now()
    where parent_id = ${parentId}`;
}

export async function deleteTask(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`delete from tasks where id = ${id} returning id`;
  return rows.length === 1;
}

/** Stamped with the wall clock, so two events of one transaction keep the order they were written. */
export async function insertEvent(
  tx: Tx,
  input: { userId: string; taskId: string; kind: string; summary: string },
): Promise<void> {
  const { userId, taskId, kind, summary } = input;
  await tx`
    insert into task_events (id, user_id, task_id, kind, summary, created_at)
    values (${uuidv7()}, ${userId}, ${taskId}, ${kind}, ${summary.slice(0, 500)}, clock_timestamp())`;
}

export async function eventsOf(
  tx: Tx,
  input: { taskId: string; limit: number },
): Promise<EntryRow[]> {
  const { taskId, limit } = input;
  return await tx<EntryRow[]>`
    select id, summary as text, kind, created_at from task_events
    where task_id = ${taskId} order by created_at desc, id desc limit ${limit}`;
}

export async function insertComment(
  tx: Tx,
  input: { userId: string; taskId: string; body: string },
): Promise<string> {
  const { userId, taskId, body } = input;
  const id = uuidv7();
  await tx`
    insert into task_comments (id, user_id, task_id, body)
    values (${id}, ${userId}, ${taskId}, ${body})`;
  return id;
}

export async function commentsOf(
  tx: Tx,
  input: { taskId: string; limit: number },
): Promise<EntryRow[]> {
  const { taskId, limit } = input;
  return await tx<EntryRow[]>`
    select id, body as text, 'comment' as kind, created_at from task_comments
    where task_id = ${taskId} order by created_at, id limit ${limit}`;
}

/**
 * Serialises dependency changes per owner, so two concurrent edits cannot each pass the cycle
 * check and together close a loop. Released when the transaction ends.
 */
export async function lockDependencies(tx: Tx, userId: string): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtextextended(${`task_dependencies:${userId}`}, 0))`;
}

/** True when `from` already reaches `to` through dependencies, so `to → from` would close a loop. */
export async function reaches(tx: Tx, input: { from: string; to: string }): Promise<boolean> {
  const { from, to } = input;
  const rows = await tx`
    with recursive chain(id) as (
      select ${from}::uuid
      union
      select d.depends_on_id from task_dependencies d join chain c on d.task_id = c.id
    )
    select 1 from chain where id = ${to} limit 1`;
  return rows.length > 0;
}

/** Adds the dependency; false when it already existed. */
export async function insertDependency(
  tx: Tx,
  input: { userId: string; taskId: string; dependsOnId: string },
): Promise<boolean> {
  const { userId, taskId, dependsOnId } = input;
  const rows = await tx`
    insert into task_dependencies (user_id, task_id, depends_on_id)
    values (${userId}, ${taskId}, ${dependsOnId})
    on conflict do nothing returning task_id`;
  return rows.length === 1;
}

export async function deleteDependency(
  tx: Tx,
  input: { taskId: string; dependsOnId: string },
): Promise<boolean> {
  const { taskId, dependsOnId } = input;
  const rows = await tx`
    delete from task_dependencies where task_id = ${taskId} and depends_on_id = ${dependsOnId}
    returning task_id`;
  return rows.length === 1;
}

export async function dependsOnLinks(tx: Tx, taskId: string): Promise<LinkRow[]> {
  return await tx<LinkRow[]>`
    select t.id, t.title, t.status from task_dependencies d join tasks t on t.id = d.depends_on_id
    where d.task_id = ${taskId} order by t.created_at, t.id`;
}

export async function blocksLinks(tx: Tx, taskId: string): Promise<LinkRow[]> {
  return await tx<LinkRow[]>`
    select t.id, t.title, t.status from task_dependencies d join tasks t on t.id = d.task_id
    where d.depends_on_id = ${taskId} order by t.created_at, t.id`;
}

/**
 * The owner's calendar day in their profile time zone. The same rule as projects (ADR-028); kept
 * here rather than shared until a third module needs it (coding standards, section 2).
 */
/** The latest task change or task event (comments included) in each project. */
export async function lastTaskActivity(
  tx: Tx,
  projectIds: string[],
): Promise<{ project_id: string; at: Date }[]> {
  if (projectIds.length === 0) return [];
  return await tx<{ project_id: string; at: Date }[]>`
    select t.project_id, max(greatest(t.updated_at, coalesce(e.at, t.updated_at))) as at
    from tasks t
    left join lateral (select max(created_at) as at from task_events where task_id = t.id) e on true
    where t.project_id = any(${projectIds})
    group by t.project_id`;
}

/** Blocked tasks per project, oldest first, at most `perProject` titles each. */
export async function blockedTasks(
  tx: Tx,
  input: { projectIds: string[]; perProject: number },
): Promise<{ project_id: string; title: string }[]> {
  const { projectIds, perProject } = input;
  if (projectIds.length === 0) return [];
  return await tx<{ project_id: string; title: string }[]>`
    select project_id, title from (
      select project_id, title, created_at, id,
        row_number() over (partition by project_id order by created_at, id) as rank
      from tasks where project_id = any(${projectIds}) and status = 'blocked'
    ) ranked
    where rank <= ${perProject}
    order by project_id, created_at, id`;
}

/**
 * Priority conflicts per project (PRJ-5): an open high-priority task that waits for an open
 * low-priority task of the same project. Oldest dependency first, at most `perProject` each.
 */
export async function priorityConflicts(
  tx: Tx,
  input: { projectIds: string[]; perProject: number },
): Promise<{ project_id: string; task: string; waits_on: string }[]> {
  const { projectIds, perProject } = input;
  if (projectIds.length === 0) return [];
  const open = [...OPEN_STATUSES];
  return await tx<{ project_id: string; task: string; waits_on: string }[]>`
    select project_id, task, waits_on from (
      select t.project_id, t.title as task, p.title as waits_on, d.created_at, d.task_id,
        row_number() over (partition by t.project_id order by d.created_at, d.task_id) as rank
      from task_dependencies d
      join tasks t on t.id = d.task_id
      join tasks p on p.id = d.depends_on_id and p.project_id = t.project_id
      where t.project_id = any(${projectIds})
        and t.priority = 'high' and p.priority = 'low'
        and t.status = any(${open}) and p.status = any(${open})
    ) ranked
    where rank <= ${perProject}
    order by project_id, created_at, task`;
}

/** Open top-level tasks per project, for the projects' cards. */
export async function countOpenTasks(
  tx: Tx,
  projectIds: string[],
): Promise<{ project_id: string; count: number }[]> {
  if (projectIds.length === 0) return [];
  const open = [...OPEN_STATUSES];
  return await tx<{ project_id: string; count: number }[]>`
    select project_id, count(*)::int as count from tasks
    where project_id = any(${projectIds}) and parent_id is null and status = any(${open})
    group by project_id`;
}
