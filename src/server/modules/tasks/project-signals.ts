/**
 * What projects need from their tasks (PRJ-5, ADR-028 update). Responsibility: open task counts,
 * latest task activity and blocked tasks per project, read at query time so task writes never lock
 * project rows. Public: openTaskCounts, projectTaskSignals, projectTaskReader (the port the projects
 * module reads through, passed in by the project routes).
 * Functions take a transaction from withOwner().
 */
import type { ProjectTaskReader, ProjectTaskSignals } from "@/server/modules/projects/service";
import type { Tx } from "@/server/platform/db/tx";
import * as repository from "./repository";

export async function openTaskCounts(tx: Tx, projectIds: string[]): Promise<Map<string, number>> {
  const rows = await repository.countOpenTasks(tx, projectIds);
  return new Map(rows.map(({ project_id, count }) => [project_id, count]));
}

/** Blocked task titles a project's health names at most (ADR-028). */
const BLOCKED_SHOWN = 5;

/** What a project's health needs from its tasks: latest task activity and blocked tasks. */
export async function projectTaskSignals(
  tx: Tx,
  projectIds: string[],
): Promise<Map<string, ProjectTaskSignals>> {
  const [activity, blocked] = await Promise.all([
    repository.lastTaskActivity(tx, projectIds),
    repository.blockedTasks(tx, { projectIds, perProject: BLOCKED_SHOWN }),
  ]);
  const signals = new Map<string, ProjectTaskSignals>(
    projectIds.map((id) => [id, { lastActivityAt: null, blockedTitles: [] }]),
  );
  for (const { project_id, at } of activity) {
    const entry = signals.get(project_id);
    if (entry !== undefined) entry.lastActivityAt = at;
  }
  for (const { project_id, title } of blocked) {
    signals.get(project_id)?.blockedTitles.push(title);
  }
  return signals;
}

/** The tasks side of the projects port: project routes pass this to the projects service. */
export const projectTaskReader: ProjectTaskReader = { openTaskCounts, projectTaskSignals };
