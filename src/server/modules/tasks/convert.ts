/**
 * Convert a task into a project milestone (design 04, section 6 sheet menu). Responsibility: in the
 * caller's transaction, add a milestone with the task's title and due date to the task's project,
 * archive the task so its history stays, and record both changes. Public: convertToMilestone.
 * Decisions: ADR-034.
 */
import type { ConvertTaskBody } from "@/contracts/tasks";
import { addProjectMilestone } from "@/server/modules/projects/service";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import * as repository from "./repository";
import { updateTaskFields } from "./service";

const MILESTONE_TITLE_LIMIT = 200;
const isOpen = (status: string) => repository.OPEN_STATUSES.some((open) => open === status);

/** The reason this task cannot become a milestone, or undefined when it can. */
async function refusalOf(tx: Tx, task: repository.TaskRow): Promise<string | undefined> {
  const { id, project_id, parent_id, status } = task;
  if (parent_id !== null) return "A subtask cannot become a milestone.";
  if (project_id === null) return "Move the task to a project first.";
  if (status === "archived") return "This task is archived.";
  const subtasks = await repository.subtasksOf(tx, [id]);
  if (subtasks.some((subtask) => isOpen(subtask.status))) {
    return "Complete or remove its open subtasks first.";
  }
  const waiting = await repository.blocksLinks(tx, id);
  if (waiting.some((link) => isOpen(link.status))) {
    return "Other open tasks wait for this one. Remove those dependencies first.";
  }
  return undefined;
}

/**
 * Throws 404 when the task does not exist, 409 version_conflict when it changed since the caller
 * read it (so a repeated request never adds a second milestone), and 409 not_convertible with the
 * reason when it is a subtask, has no project, is archived, has open subtasks or open tasks wait
 * for it. A completed task gives a milestone completed when the task was. Returns the project and milestone ids.
 */
export async function convertToMilestone(
  tx: Tx,
  input: { userId: string; id: string; body: ConvertTaskBody; now: Date },
): Promise<{ projectId: string; milestoneId: string }> {
  const { userId, id, body, now } = input;
  const task = await repository.lockTask(tx, id);
  if (task === undefined) throw errors.notFound();
  const { title, due_date: dueDate, project_id: projectId, status, version, completed_at } = task;
  if (version !== body.version) {
    throw errors.conflict(
      "version_conflict",
      "This task changed since you opened it. Reload and try again.",
    );
  }
  const refusal = await refusalOf(tx, task);
  if (refusal !== undefined || projectId === null) {
    throw errors.conflict("not_convertible", refusal ?? "Move the task to a project first.");
  }
  const milestoneTitle = title.slice(0, MILESTONE_TITLE_LIMIT);
  const milestoneId = await addProjectMilestone(tx, {
    userId,
    projectId,
    body: { title: milestoneTitle, dueDate },
    doneAt: status === "completed" ? (completed_at ?? now) : null,
  });
  await updateTaskFields(tx, { userId, id, body: { version, status: "archived" } });
  await repository.insertEvent(tx, {
    userId,
    taskId: id,
    kind: "task_updated",
    summary: `Converted to the project milestone "${milestoneTitle}"; the task was archived.`,
  });
  return { projectId, milestoneId };
}
