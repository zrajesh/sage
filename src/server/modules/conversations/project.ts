/**
 * The project a chat belongs to (design 04 sections 4 and 5). This module stores only the project's
 * id; names come from the projects service, read in one query per list.
 */
import type { ChatProject } from "@/contracts/chat";
import { projectNames } from "@/server/modules/projects/service";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";

export type ProjectNames = Map<string, string>;

export function projectOf(names: ProjectNames, projectId: string | null): ChatProject | null {
  const name = projectId === null ? undefined : names.get(projectId);
  return projectId === null || name === undefined ? null : { id: projectId, name };
}

/** The names of the projects the chats belong to, read in one query. */
export async function projectNamesOf(
  tx: Tx,
  rows: readonly { project_id: string | null }[],
): Promise<ProjectNames> {
  const ids = rows.flatMap(({ project_id }) => (project_id === null ? [] : [project_id]));
  return ids.length === 0 ? new Map() : await projectNames(tx, ids);
}

/**
 * Refuses a project the owner does not have. The composite foreign key also refuses another
 * owner's project, but this answers with a 400 the screen can show.
 */
export async function assertOwnProject(tx: Tx, projectId: string): Promise<void> {
  if (!(await projectNames(tx, [projectId])).has(projectId)) {
    throw errors.invalidInput("That project was not found.", { fields: ["projectId"] });
  }
}
