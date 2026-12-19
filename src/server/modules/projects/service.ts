/**
 * Projects service (PRJ-1 to PRJ-3, PRJ-5). Responsibility: project records and their health, with
 * an activity row written in the same transaction as every change it describes. Public: validId,
 * createProject, listProjectItems, projectOverview, inactiveProjects, openProjectNames, getProjectDetail, updateProjectFields, removeProject,
 * projectName, projectNames, ensureProject, addProjectMilestone, projectStatusReport. Functions take a transaction from withOwner();
 * milestones, decisions and risks live in items.ts, and list cards are built in cards.ts.
 * Reads that show task counts take a ProjectTaskReader from the caller (the tasks module provides
 * it), so this module never imports tasks.
 */
import * as z from "zod/mini";
import type {
  CreateProjectBody,
  MilestoneBody,
  ProjectDetail,
  ProjectItem,
  ProjectOverviewList,
  StatusReport,
  UpdateProjectBody,
} from "@/contracts/projects";
import { ownerTimeZone, ownerToday } from "@/server/modules/access/service";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import { itemsFor, overviewFor, toMilestone, toRisk, type ProjectTaskReader } from "./cards";
import { addMilestone, changeMilestone } from "./items";
import { nextAction } from "./recommend";
import { buildStatusReport, REPORT_ACTIVITY_LIMIT, REPORT_PERIOD_DAYS } from "./report";
import * as repository from "./repository";

export type { ProjectTaskReader, ProjectTaskSignals } from "./cards";

const UNIQUE_VIOLATION = "23505";
const LIST_LIMIT = 200;
const ACTIVITY_LIMIT = 50;
const NAME_TAKEN = "A project with this name already exists.";
const VERSION_CONFLICT = "This project changed since you opened it. Reload and try again.";
const DATES_OUT_OF_ORDER = "The start date must be on or before the target date.";

/** A project, milestone or risk id from a URL; anything that is not a UUID is simply not found. */
export function validId(id: string): string {
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  return id;
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === UNIQUE_VIOLATION;
}

/** Runs a write that may hit the case-insensitive name index and reports it as a conflict. */
async function guardName<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw errors.conflict("name_taken", NAME_TAKEN);
    }
    throw error;
  }
}

export async function createProject(
  tx: Tx,
  input: { userId: string; body: CreateProjectBody },
): Promise<string> {
  const { userId, body } = input;
  const { name, description, objective, priority, startDate, targetDate } = body;
  if (await repository.nameTaken(tx, { name })) {
    throw errors.conflict("name_taken", NAME_TAKEN);
  }
  const id = await guardName(() =>
    repository.insertProject(tx, {
      userId,
      name,
      description,
      objective,
      priority,
      startDate,
      targetDate,
    }),
  );
  await repository.insertActivity(tx, {
    userId,
    projectId: id,
    kind: "project_created",
    summary: `Project "${name}" created.`,
  });
  return id;
}

export async function listProjectItems(
  tx: Tx,
  input: { status: string | undefined; tasks: ProjectTaskReader },
): Promise<ProjectItem[]> {
  const { status, tasks } = input;
  const rows = await repository.listProjects(tx, { status, limit: LIST_LIMIT });
  return await itemsFor(tx, { rows, tasks });
}

/** How many projects Home shows in Project health. */
const OVERVIEW_LIMIT = 5;

/** Active projects for Home, worst health first (HOME-1), with how many there are in all. */
export async function projectOverview(
  tx: Tx,
  tasks: ProjectTaskReader,
): Promise<ProjectOverviewList> {
  const rows = await repository.listProjects(tx, { status: "active", limit: LIST_LIMIT });
  const items = await overviewFor(tx, { rows, tasks });
  return { items: items.slice(0, OVERVIEW_LIMIT), total: items.length };
}

/** Active projects with nothing changed on them or their tasks since `before` (PRO-1, ADR-083). */
export async function inactiveProjects(
  tx: Tx,
  input: { tasks: ProjectTaskReader; before: Date },
): Promise<{ projects: { id: string; name: string; lastActivityAt: Date }[]; complete: boolean }> {
  const { tasks, before } = input;
  // Least recently active first: those are the candidates, so a cap never hides them.
  const rows = await repository.listProjects(tx, {
    ...{ status: "active", limit: LIST_LIMIT },
    order: "oldest",
  });
  const ids = rows.map(({ id }) => id);
  const signals = await tasks.projectTaskSignals(tx, ids);
  const projects = rows.flatMap(({ id, name, last_activity_at }) => {
    const taskActivity = signals.get(id)?.lastActivityAt?.getTime() ?? 0;
    const lastActivityAt = new Date(Math.max(last_activity_at.getTime(), taskActivity));
    return lastActivityAt < before ? [{ id, name, lastActivityAt }] : [];
  });
  return { projects, complete: rows.length < LIST_LIMIT };
}

/** Names of the owner's projects that are not archived, for the chat prompt (TSK-6). */
export async function openProjectNames(tx: Tx): Promise<string[]> {
  const rows = await tx<{ name: string }[]>`
    select name from projects where status <> 'archived' order by updated_at desc limit 50`;
  return rows.map(({ name }) => name);
}

const toActivity = ({ id, kind, summary, created_at }: repository.ActivityRow) => ({
  id,
  kind,
  summary,
  createdAt: created_at.toISOString(),
});

export async function getProjectDetail(
  tx: Tx,
  input: { id: string; tasks: ProjectTaskReader },
): Promise<ProjectDetail> {
  const { id, tasks } = input;
  const row = await repository.findProject(tx, id);
  if (row === undefined) {
    throw errors.notFound();
  }
  const [[project], milestones, risks, decisions, activity] = await Promise.all([
    itemsFor(tx, { rows: [row], tasks }),
    repository.milestonesOf(tx, [id]),
    repository.risksOf(tx, [id]),
    repository.decisionsOf(tx, id),
    repository.listActivity(tx, { projectId: id, limit: ACTIVITY_LIMIT }),
  ]);
  if (project === undefined) {
    throw errors.notFound();
  }
  const records: Omit<ProjectDetail, "recommendation"> = {
    project,
    milestones: milestones.map(toMilestone),
    decisions: decisions.map(({ id: decisionId, decided_on, decision, reason, alternatives }) => ({
      id: decisionId,
      decidedOn: decided_on,
      decision,
      reason,
      alternatives,
    })),
    risks: risks.map(toRisk),
    activity: activity.map(toActivity),
  };
  const clock = { today: await ownerToday(tx), now: new Date() };
  return { ...records, recommendation: nextAction(records, clock) };
}

/**
 * The status report (PRJ-4) from the project's records, with every change of the report period
 * (up to REPORT_ACTIVITY_LIMIT rows), not only the latest rows the project screen shows.
 */
export async function projectStatusReport(
  tx: Tx,
  input: { id: string; tasks: ProjectTaskReader; now: Date },
): Promise<StatusReport> {
  const { id, tasks, now } = input;
  const detail = await getProjectDetail(tx, { id, tasks });
  const since = new Date(now.getTime() - REPORT_PERIOD_DAYS * 86_400_000);
  const [timeZone, recent] = await Promise.all([
    ownerTimeZone(tx),
    repository.activitySince(tx, { projectId: id, since, limit: REPORT_ACTIVITY_LIMIT }),
  ]);
  const { rows, total } = recent;
  return buildStatusReport(
    { ...detail, activity: rows.map(toActivity) },
    { now, timeZone, moreActivity: total - rows.length },
  );
}

const EDITABLE_COLUMNS = [
  "name",
  "description",
  "objective",
  "status",
  "priority",
  "start_date",
  "target_date",
] as const;

function changesOf(
  current: repository.ProjectRow,
  body: UpdateProjectBody,
): repository.ProjectChanges {
  const { name, description, objective, status, priority, startDate, targetDate } = body;
  const proposed = {
    name,
    description,
    objective,
    status,
    priority,
    start_date: startDate,
    target_date: targetDate,
  };
  const changes: repository.ProjectChanges = {};
  for (const column of EDITABLE_COLUMNS) {
    const value = proposed[column];
    if (value !== undefined && value !== current[column]) {
      Object.assign(changes, { [column]: value });
    }
  }
  return changes;
}

function activityFor(
  before: repository.ProjectRow,
  changes: repository.ProjectChanges,
): { kind: "status_changed" | "project_updated"; summary: string } {
  const { name: oldName, status: oldStatus } = before;
  const { status, name = oldName } = changes;
  if (status !== undefined) {
    return { kind: "status_changed", summary: `Status changed from ${oldStatus} to ${status}.` };
  }
  const fields = Object.keys(changes).map((column) => column.replace("_", " "));
  return { kind: "project_updated", summary: `"${name}" updated: ${fields.join(", ")}.` };
}

/**
 * Applies the changed fields only; an edit that changes nothing writes no activity and keeps the
 * version. Throws 409 version_conflict when the project changed since the caller read it.
 */
export async function updateProjectFields(
  tx: Tx,
  input: { userId: string; id: string; body: UpdateProjectBody },
): Promise<void> {
  const { userId, id, body } = input;
  const current = await repository.lockProject(tx, id);
  if (current === undefined) {
    throw errors.notFound();
  }
  const { version, start_date: oldStart, target_date: oldTarget } = current;
  if (version !== body.version) {
    throw errors.conflict("version_conflict", VERSION_CONFLICT);
  }
  const changes = changesOf(current, body);
  const { start_date = oldStart, target_date = oldTarget, name } = changes;
  if (start_date !== null && target_date !== null && start_date > target_date) {
    throw errors.invalidInput(DATES_OUT_OF_ORDER, { fields: ["startDate", "targetDate"] });
  }
  if (Object.keys(changes).length === 0) {
    return;
  }
  if (name !== undefined && (await repository.nameTaken(tx, { name, exceptId: id }))) {
    throw errors.conflict("name_taken", NAME_TAKEN);
  }
  await guardName(() => repository.updateProject(tx, { id, changes }));
  const { kind, summary } = activityFor(current, changes);
  await repository.insertActivity(tx, { userId, projectId: id, kind, summary });
}

/** Deletes a project and, through its keys, every milestone, decision, risk and activity row. */
export async function removeProject(tx: Tx, id: string): Promise<void> {
  if (!(await repository.deleteProject(tx, id))) {
    throw errors.notFound();
  }
}

/**
 * The id of the owner's project with this name (any letter case), created when there is none.
 * For onboarding (ADR-017): an existing project is never changed.
 */
export async function ensureProject(
  tx: Tx,
  input: { userId: string; name: string; objective: string; status: "active" | "paused" },
): Promise<string> {
  const { userId, name, objective, status } = input;
  const existing = await repository.findByName(tx, name);
  if (existing !== undefined) {
    return existing;
  }
  const id = await repository.insertProject(tx, {
    userId,
    status,
    name,
    description: "",
    objective,
    priority: "medium",
    startDate: null,
    targetDate: null,
  });
  await repository.insertActivity(tx, {
    userId,
    projectId: id,
    kind: "project_created",
    summary: `Project "${name}" created during setup.`,
  });
  return id;
}

/** The project's name, or undefined when the owner has no such project. For other modules. */
export async function projectName(tx: Tx, id: string): Promise<string | undefined> {
  return (await repository.findProject(tx, id))?.name;
}

/** Names of the owner's projects among `ids`; ids of other owners or deleted projects are absent. */
export async function projectNames(tx: Tx, ids: string[]): Promise<Map<string, string>> {
  const rows = await repository.namesOf(tx, [...new Set(ids)]);
  return new Map(rows.map(({ id, name }) => [id, name]));
}

/** The owner's one open project with this name (ignoring case), or undefined when none or several. */
export async function projectNamed(
  tx: Tx,
  name: string,
): Promise<{ id: string; name: string } | undefined> {
  const rows = await repository.openProjectsNamed(tx, { name, limit: 2 });
  return rows.length === 1 ? rows[0] : undefined;
}

/**
 * Adds a milestone for another module (a task converted to a milestone, ADR-034), completed at
 * `now` when `isDone`. Throws 404 when the owner has no such project. Returns the milestone id.
 */
export async function addProjectMilestone(
  tx: Tx,
  input: { userId: string; projectId: string; body: MilestoneBody; doneAt: Date | null },
): Promise<string> {
  const { userId, projectId, body, doneAt } = input;
  const milestoneId = await addMilestone(tx, { userId, projectId, body });
  if (doneAt !== null) {
    const done = { isCompleted: true };
    await changeMilestone(tx, { userId, projectId, milestoneId, body: done, now: doneAt });
  }
  return milestoneId;
}
