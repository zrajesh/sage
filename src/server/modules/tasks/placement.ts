/**
 * Where a new or moved task belongs (TSK-1, TSK-3). Responsibility: check that a project exists for
 * the owner and that a subtask's parent is a top-level task, taking the parent's project.
 * Public: requireProject, placementOf. Takes a transaction from withOwner().
 */
import type { CreateTaskBody } from "@/contracts/tasks";
import { projectNames } from "@/server/modules/projects/service";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import * as repository from "./repository";

export async function requireProject(tx: Tx, projectId: string): Promise<void> {
  if (!(await projectNames(tx, [projectId])).has(projectId)) {
    throw errors.invalidInput("That project was not found.", { fields: ["projectId"] });
  }
}

/** The project a new task belongs to: a subtask always takes its parent's. */
export async function placementOf(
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
