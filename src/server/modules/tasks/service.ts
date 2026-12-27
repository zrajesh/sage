/**
 * Tasks service (TSK-1 to TSK-5, TSK-8). Responsibility: task records, their views and overdue
 * state, with an event row written in the same transaction as every change it describes.
 * Public: validId, createTask, listTaskItems, getTaskDetail, updateTaskFields, removeTask,
 * openTaskCounts, projectTaskSignals, projectTaskReader; the chat tool from from-chat.ts (createTaskFromChat, chatTaskTool).
 * Functions take a transaction from withOwner(); dependencies and comments live in links.ts.
 * Decisions: ADR-031.
 */
import * as z from "zod/mini";
import {
  TASK_PRIORITY_VALUES,
  TASK_STATUS_VALUES,
  type CreateTaskBody,
  type TaskDetail,
  type TaskItem,
  type TaskListQuery,
  type UpdateTaskBody,
} from "@/contracts/tasks";
import { projectNames } from "@/server/modules/projects/service";
import { ownerToday } from "@/server/modules/access/service";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import * as repository from "./repository";

export {
  asksForTask,
  CHAT_TASK_TOOL_ID,
  chatTaskResultSchema,
  chatTaskTool,
  createTaskFromChat,
  type ChatTaskInput,
  type ChatTaskResult,
  type CreatedChatTask,
} from "./from-chat";
export { openTaskCounts, projectTaskReader, projectTaskSignals } from "./project-signals";
export {
  completedTasks,
  countCompletedTasks,
  dueTasks,
  pressingDueTasks,
  openTasksDueBy,
  projectMovement,
  slippedTasks,
  upcomingTasks,
  type BriefingTask,
  type ProjectMovement,
} from "./briefing-reads";

const LIST_LIMIT = 200;
const HISTORY_LIMIT = 100;
const VERSION_CONFLICT = "This task changed since you opened it. Reload and try again.";
const DATES_OUT_OF_ORDER = "The start date must be on or before the due date.";
const statusSchema = z.enum(TASK_STATUS_VALUES);
const prioritySchema = z.enum(TASK_PRIORITY_VALUES);

/** A task id from a URL; anything that is not a UUID is simply not found. */
export function validId(id: string): string {
  if (!z.uuid().safeParse(id).success) throw errors.notFound();
  return id;
}

const isOpen = (status: string) => repository.OPEN_STATUSES.some((open) => open === status);

async function requireProject(tx: Tx, projectId: string): Promise<void> {
  if (!(await projectNames(tx, [projectId])).has(projectId)) {
    throw errors.invalidInput("That project was not found.", { fields: ["projectId"] });
  }
}

/** The project a new task belongs to: a subtask always takes its parent's. */
async function placementOf(
  tx: Tx,
  body: CreateTaskBody,
): Promise<{ projectId: string | null; parentId: string | null }> {
  const { parentId, projectId } = body;
  if (parentId === null) {
    if (projectId !== null) await requireProject(tx, projectId);
    return { projectId, parentId: null };
  }
  // Locked so a concurrent move of the parent cannot leave the new subtask in the old project.
  const parent = await repository.lockTask(tx, parentId);
  if (parent === undefined) {
    throw errors.invalidInput("That parent task was not found.", { fields: ["parentId"] });
  }
  const { id, parent_id, project_id } = parent;
  if (parent_id !== null) {
    throw errors.invalidInput("A subtask cannot have subtasks of its own.", {
      fields: ["parentId"],
    });
  }
  return { projectId: project_id, parentId: id };
}

export async function createTask(
  tx: Tx,
  input: { userId: string; body: CreateTaskBody },
): Promise<string> {
  const { userId, body } = input;
  const { title, description, status, priority, scheduledOn, dueDate } = body;
  const { projectId, parentId } = await placementOf(tx, body);
  const id = await repository.insertTask(tx, {
    userId,
    projectId,
    parentId,
    title,
    description,
    status,
    priority,
    scheduledOn,
    dueDate,
  });
  await repository.insertEvent(tx, {
    userId,
    taskId: id,
    kind: "task_created",
    summary: "Task created.",
  });
  if (parentId !== null) {
    await repository.insertEvent(tx, {
      userId,
      taskId: parentId,
      kind: "subtask_added",
      summary: `Subtask "${title}" added.`,
    });
  }
  return id;
}

type Related = {
  today: string;
  names: Map<string, string>;
  subtasks: repository.TaskRow[];
  openDependencies: Map<string, number>;
};

function toItem(row: repository.TaskRow, related: Related): TaskItem {
  const { id, title, description, status, priority, project_id, parent_id } = row;
  const { scheduled_on, due_date, completed_at, created_at, version } = row;
  const { today, names, subtasks, openDependencies } = related;
  const own = subtasks.filter((subtask) => subtask.parent_id === id);
  return {
    id,
    title,
    description,
    status: statusSchema.parse(status),
    priority: prioritySchema.parse(priority),
    projectId: project_id,
    projectName: project_id === null ? null : (names.get(project_id) ?? null),
    parentId: parent_id,
    scheduledOn: scheduled_on,
    dueDate: due_date,
    isOverdue: isOpen(status) && due_date !== null && due_date < today,
    openDependencies: openDependencies.get(id) ?? 0,
    subtasks: {
      total: own.length,
      completed: own.filter((subtask) => subtask.status === "completed").length,
    },
    completedAt: completed_at?.toISOString() ?? null,
    createdAt: created_at.toISOString(),
    version,
  };
}

async function itemsFor(
  tx: Tx,
  input: { rows: repository.TaskRow[]; today: string },
): Promise<TaskItem[]> {
  const { rows, today } = input;
  const ids = rows.map(({ id }) => id);
  const projectIds = rows.flatMap(({ project_id }) => (project_id === null ? [] : [project_id]));
  const [names, subtasks, openDependencies] = await Promise.all([
    projectNames(tx, projectIds),
    repository.subtasksOf(tx, ids),
    repository.openDependencyCounts(tx, ids),
  ]);
  return rows.map((row) => toItem(row, { today, names, subtasks, openDependencies }));
}

export async function listTaskItems(
  tx: Tx,
  query: TaskListQuery,
): Promise<{ items: TaskItem[]; today: string }> {
  const { view, projectId, priority, search } = query;
  const today = await ownerToday(tx);
  const rows = await repository.listTasks(tx, {
    view,
    today,
    projectId,
    priority,
    search,
    limit: LIST_LIMIT,
  });
  return { items: await itemsFor(tx, { rows, today }), today };
}

const toLink = ({ id, title, status }: repository.LinkRow) => ({
  id,
  title,
  status: statusSchema.parse(status),
});
const toEntry = ({ id, kind, text, created_at }: repository.EntryRow) => ({
  id,
  kind,
  text,
  createdAt: created_at.toISOString(),
});

export async function getTaskDetail(tx: Tx, id: string): Promise<TaskDetail> {
  const row = await repository.findTask(tx, id);
  if (row === undefined) throw errors.notFound();
  const today = await ownerToday(tx);
  const [[task], subtaskRows, dependsOn, blocks, comments, events] = await Promise.all([
    itemsFor(tx, { rows: [row], today }),
    repository.subtasksOf(tx, [id]),
    repository.dependsOnLinks(tx, id),
    repository.blocksLinks(tx, id),
    repository.commentsOf(tx, { taskId: id, limit: HISTORY_LIMIT }),
    repository.eventsOf(tx, { taskId: id, limit: HISTORY_LIMIT }),
  ]);
  if (task === undefined) throw errors.notFound();
  return {
    task,
    subtasks: await itemsFor(tx, { rows: subtaskRows, today }),
    dependsOn: dependsOn.map(toLink),
    blocks: blocks.map(toLink),
    comments: comments.map(toEntry).map(({ id: commentId, text, createdAt }) => ({
      id: commentId,
      body: text,
      createdAt,
    })),
    events: events.map(toEntry).map(({ id: eventId, kind, text, createdAt }) => ({
      id: eventId,
      kind,
      summary: text,
      createdAt,
    })),
  };
}

const FIELD_LABELS = {
  title: "title",
  description: "description",
  priority: "priority",
  project_id: "project",
  scheduled_on: "start date",
  due_date: "due date",
} as const;
type Field = keyof typeof FIELD_LABELS;
const FIELDS = Object.keys(FIELD_LABELS).filter((key): key is Field => key in FIELD_LABELS);

function changesOf(current: repository.TaskRow, body: UpdateTaskBody): repository.TaskChanges {
  const { title, description, priority, projectId, scheduledOn, dueDate, status } = body;
  const proposed = {
    title,
    description,
    priority,
    project_id: projectId,
    scheduled_on: scheduledOn,
    due_date: dueDate,
  };
  const changes: repository.TaskChanges = {};
  for (const field of FIELDS) {
    const value = proposed[field];
    if (value !== undefined && value !== current[field]) Object.assign(changes, { [field]: value });
  }
  if (status !== undefined && status !== current.status) {
    Object.assign(changes, { status, completed_at: status === "completed" ? new Date() : null });
  }
  return changes;
}

async function checkChanges(
  tx: Tx,
  input: { current: repository.TaskRow; changes: repository.TaskChanges },
): Promise<void> {
  const { current, changes } = input;
  const { scheduled_on: oldStart, due_date: oldDue, parent_id } = current;
  const { scheduled_on = oldStart, due_date = oldDue } = changes;
  if (scheduled_on !== null && due_date !== null && scheduled_on > due_date) {
    throw errors.invalidInput(DATES_OUT_OF_ORDER, { fields: ["scheduledOn", "dueDate"] });
  }
  const { project_id: projectId } = changes;
  if (projectId === undefined) return;
  if (parent_id !== null) {
    throw errors.invalidInput("A subtask takes its parent's project.", { fields: ["projectId"] });
  }
  if (projectId !== null) await requireProject(tx, projectId);
}

async function recordChanges(
  tx: Tx,
  input: { userId: string; current: repository.TaskRow; changes: repository.TaskChanges },
): Promise<void> {
  const { userId, current, changes } = input;
  const { id: taskId, status: oldStatus } = current;
  const { status } = changes;
  if (status !== undefined) {
    const summary = `Status changed from ${oldStatus.replace("_", " ")} to ${status.replace("_", " ")}.`;
    await repository.insertEvent(tx, { userId, taskId, kind: "status_changed", summary });
  }
  const fields = FIELDS.filter((field) => changes[field] !== undefined);
  if (fields.length > 0) {
    const summary = `Updated ${fields.map((field) => FIELD_LABELS[field]).join(", ")}.`;
    await repository.insertEvent(tx, { userId, taskId, kind: "task_updated", summary });
  }
}

/**
 * Applies the changed fields only; an edit that changes nothing writes no event and keeps the
 * version. Completing sets the completion time and leaving "completed" clears it. Throws 409
 * version_conflict when the task changed since the caller read it. Returns the task's version
 * after the edit, so the caller can send its next edit without reloading first.
 */
export async function updateTaskFields(
  tx: Tx,
  input: { userId: string; id: string; body: UpdateTaskBody },
): Promise<number> {
  const { userId, id, body } = input;
  const current = await repository.lockTask(tx, id);
  if (current === undefined) throw errors.notFound();
  if (current.version !== body.version) {
    throw errors.conflict("version_conflict", VERSION_CONFLICT);
  }
  const changes = changesOf(current, body);
  await checkChanges(tx, { current, changes });
  if (Object.keys(changes).length === 0) return current.version;
  await repository.updateTask(tx, { id, changes });
  const { project_id: projectId } = changes;
  if (projectId !== undefined) await repository.moveSubtasks(tx, { parentId: id, projectId });
  await recordChanges(tx, { userId, current, changes });
  return current.version + 1;
}

/** Deletes a task and, through its keys, its subtasks, dependencies, comments and events. */
export async function removeTask(tx: Tx, id: string): Promise<void> {
  if (!(await repository.deleteTask(tx, id))) throw errors.notFound();
}

/** Open top-level tasks per project ID; projects without any are left out of the map. */
