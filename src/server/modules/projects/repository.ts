/** Project persistence. Only this file queries project tables. Takes a withOwner() transaction. */
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";

export type ProjectRow = {
  id: string;
  name: string;
  description: string;
  objective: string;
  status: string;
  priority: string;
  start_date: string | null;
  target_date: string | null;
  last_activity_at: Date;
  created_at: Date;
  version: number;
};

export type MilestoneRow = {
  id: string;
  project_id: string;
  title: string;
  due_date: string | null;
  completed_at: Date | null;
};

export type RiskRow = {
  id: string;
  project_id: string;
  title: string;
  likelihood: string;
  impact: string;
  mitigation: string;
  status: string;
};

export type DecisionRow = {
  id: string;
  decided_on: string;
  decision: string;
  reason: string;
  alternatives: string;
};

export type ActivityRow = { id: string; kind: string; summary: string; created_at: Date };

// Dates come back as text so a calendar date never shifts with the server's time zone.
const PROJECT_COLUMNS = `id, name, description, objective, status, priority,
  start_date::text as start_date, target_date::text as target_date, last_activity_at, created_at, version`;
const MILESTONE_COLUMNS = "id, project_id, title, due_date::text as due_date, completed_at";
const RISK_COLUMNS = "id, project_id, title, likelihood, impact, mitigation, status";

export type NewProject = {
  userId: string;
  status?: string | undefined;
  name: string;
  description: string;
  objective: string;
  priority: string;
  startDate: string | null;
  targetDate: string | null;
};

export async function findByName(tx: Tx, name: string): Promise<string | undefined> {
  const rows = await tx<
    { id: string }[]
  >`select id from projects where lower(name) = lower(${name})`;
  return rows[0]?.id;
}

export async function nameTaken(
  tx: Tx,
  input: { name: string; exceptId?: string | undefined },
): Promise<boolean> {
  const { name, exceptId = null } = input;
  const rows = await tx`
    select 1 from projects
    where lower(name) = lower(${name}) and (${exceptId}::uuid is null or id <> ${exceptId})`;
  return rows.length > 0;
}

export async function insertProject(tx: Tx, input: NewProject): Promise<string> {
  const { userId, name, description, objective, priority, startDate, targetDate } = input;
  const { status = "active" } = input;
  const id = uuidv7();
  await tx`
    insert into projects (id, user_id, name, description, objective, status, priority, start_date,
      target_date)
    values (${id}, ${userId}, ${name}, ${description}, ${objective}, ${status}, ${priority},
      ${startDate}, ${targetDate})`;
  return id;
}

export async function findProject(tx: Tx, id: string): Promise<ProjectRow | undefined> {
  const rows = await tx<ProjectRow[]>`
    select ${tx.unsafe(PROJECT_COLUMNS)} from projects where id = ${id}`;
  return rows[0];
}

/** Row lock so two edits of one project apply one after the other. */
export async function lockProject(tx: Tx, id: string): Promise<ProjectRow | undefined> {
  const rows = await tx<ProjectRow[]>`
    select ${tx.unsafe(PROJECT_COLUMNS)} from projects where id = ${id} for update`;
  return rows[0];
}

export async function listProjects(
  tx: Tx,
  input: { status: string | undefined; limit: number; order?: "recent" | "oldest" },
): Promise<ProjectRow[]> {
  const { status = null, limit, order = "recent" } = input;
  const orderBy =
    order === "oldest" ? "last_activity_at asc, id asc" : "last_activity_at desc, id desc";
  return await tx<ProjectRow[]>`
    select ${tx.unsafe(PROJECT_COLUMNS)} from projects
    where (${status}::text is null or status = ${status})
    order by ${tx.unsafe(orderBy)} limit ${limit}`;
}

export type ProjectChanges = Partial<{
  name: string;
  description: string;
  objective: string;
  status: string;
  priority: string;
  start_date: string | null;
  target_date: string | null;
}>;

export async function updateProject(
  tx: Tx,
  input: { id: string; changes: ProjectChanges },
): Promise<void> {
  const { id, changes } = input;
  const columns = Object.keys(changes);
  if (columns.length === 0) {
    return;
  }
  await tx`
    update projects set ${tx(changes, columns)}, version = version + 1, updated_at = now()
    where id = ${id}`;
}

export async function deleteProject(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`delete from projects where id = ${id} returning id`;
  return rows.length === 1;
}

export async function insertActivity(
  tx: Tx,
  input: {
    userId: string;
    projectId: string;
    kind: string;
    summary: string;
    subjectId?: string | undefined;
  },
): Promise<void> {
  const { userId, projectId, kind, summary, subjectId = null } = input;
  await tx`
    insert into project_activities (id, user_id, project_id, kind, summary, subject_id)
    values (${uuidv7()}, ${userId}, ${projectId}, ${kind}, ${summary.slice(0, 500)}, ${subjectId})`;
  await tx`update projects set last_activity_at = now() where id = ${projectId}`;
}

export async function listActivity(
  tx: Tx,
  input: { projectId: string; limit: number },
): Promise<ActivityRow[]> {
  const { projectId, limit } = input;
  return await tx<ActivityRow[]>`
    select id, kind, summary, created_at from project_activities where project_id = ${projectId}
    order by created_at desc, id desc limit ${limit}`;
}

/** Activity since an instant, newest first, with how many rows there are in all. */
export async function activitySince(
  tx: Tx,
  input: { projectId: string; since: Date; limit: number },
): Promise<{ rows: ActivityRow[]; total: number }> {
  const { projectId, since, limit } = input;
  const rows = await tx<(ActivityRow & { total: number })[]>`
    select id, kind, summary, created_at, count(*) over ()::int as total
    from project_activities where project_id = ${projectId} and created_at >= ${since}
    order by created_at desc, id desc limit ${limit}`;
  return { rows, total: rows[0]?.total ?? 0 };
}

export async function milestonesOf(tx: Tx, projectIds: string[]): Promise<MilestoneRow[]> {
  if (projectIds.length === 0) return [];
  return await tx<MilestoneRow[]>`
    select ${tx.unsafe(MILESTONE_COLUMNS)} from project_milestones
    where project_id = any(${projectIds}::uuid[])
    order by due_date nulls last, position, created_at`;
}

export async function risksOf(tx: Tx, projectIds: string[]): Promise<RiskRow[]> {
  if (projectIds.length === 0) return [];
  return await tx<RiskRow[]>`
    select ${tx.unsafe(RISK_COLUMNS)} from project_risks
    where project_id = any(${projectIds}::uuid[]) order by created_at desc, id desc`;
}

export async function decisionsOf(tx: Tx, projectId: string): Promise<DecisionRow[]> {
  return await tx<DecisionRow[]>`
    select id, decided_on::text as decided_on, decision, reason, alternatives
    from project_decisions where project_id = ${projectId}
    order by decided_on desc, created_at desc limit 200`;
}

export async function insertMilestone(
  tx: Tx,
  input: { userId: string; projectId: string; title: string; dueDate: string | null },
): Promise<string> {
  const { userId, projectId, title, dueDate } = input;
  const id = uuidv7();
  await tx`
    insert into project_milestones (id, user_id, project_id, title, due_date)
    values (${id}, ${userId}, ${projectId}, ${title}, ${dueDate})`;
  return id;
}

export async function findMilestone(tx: Tx, id: string): Promise<MilestoneRow | undefined> {
  const rows = await tx<MilestoneRow[]>`
    select ${tx.unsafe(MILESTONE_COLUMNS)} from project_milestones where id = ${id} for update`;
  return rows[0];
}

export async function updateMilestone(
  tx: Tx,
  input: { id: string; title: string; dueDate: string | null; completedAt: Date | null },
): Promise<void> {
  const { id, title, dueDate, completedAt } = input;
  await tx`
    update project_milestones
    set title = ${title}, due_date = ${dueDate}, completed_at = ${completedAt}, updated_at = now()
    where id = ${id}`;
}

export async function deleteMilestone(tx: Tx, id: string): Promise<void> {
  await tx`delete from project_milestones where id = ${id}`;
}

export async function insertDecision(
  tx: Tx,
  input: {
    userId: string;
    projectId: string;
    decidedOn: string;
    decision: string;
    reason: string;
    alternatives: string;
  },
): Promise<string> {
  const { userId, projectId, decidedOn, decision, reason, alternatives } = input;
  const id = uuidv7();
  await tx`
    insert into project_decisions (id, user_id, project_id, decided_on, decision, reason, alternatives)
    values (${id}, ${userId}, ${projectId}, ${decidedOn}, ${decision}, ${reason}, ${alternatives})`;
  return id;
}

export async function insertRisk(
  tx: Tx,
  input: {
    userId: string;
    projectId: string;
    title: string;
    likelihood: string;
    impact: string;
    mitigation: string;
  },
): Promise<string> {
  const { userId, projectId, title, likelihood, impact, mitigation } = input;
  const id = uuidv7();
  await tx`
    insert into project_risks (id, user_id, project_id, title, likelihood, impact, mitigation)
    values (${id}, ${userId}, ${projectId}, ${title}, ${likelihood}, ${impact}, ${mitigation})`;
  return id;
}

export async function findRisk(tx: Tx, id: string): Promise<RiskRow | undefined> {
  const rows = await tx<RiskRow[]>`
    select ${tx.unsafe(RISK_COLUMNS)} from project_risks where id = ${id} for update`;
  return rows[0];
}

export async function updateRisk(tx: Tx, input: Omit<RiskRow, "project_id">): Promise<void> {
  const { id, title, likelihood, impact, mitigation, status } = input;
  await tx`
    update project_risks
    set title = ${title}, likelihood = ${likelihood}, impact = ${impact},
      mitigation = ${mitigation}, status = ${status}, updated_at = now()
    where id = ${id}`;
}

export async function namesOf(tx: Tx, ids: string[]): Promise<{ id: string; name: string }[]> {
  if (ids.length === 0) return [];
  return await tx<{ id: string; name: string }[]>`
    select id, name from projects where id = any(${ids})`;
}

/** Open (not archived) projects with this name, ignoring case. */
export async function openProjectsNamed(
  tx: Tx,
  input: { name: string; limit: number },
): Promise<{ id: string; name: string }[]> {
  const { name, limit } = input;
  return await tx<{ id: string; name: string }[]>`
    select id, name from projects
    where lower(name) = lower(${name}) and status <> 'archived'
    limit ${limit}`;
}

export type ContextDecisionRow = {
  project: string;
  decided_on: string;
  decision: string;
  reason: string;
};

/** The newest decisions of projects that are not archived, cut to `maxChars` in SQL (AGT-2). */
export async function recentOpenDecisions(
  tx: Tx,
  input: { limit: number; maxChars: number },
): Promise<ContextDecisionRow[]> {
  const { limit, maxChars } = input;
  return await tx<ContextDecisionRow[]>`
    select p.name as project, d.decided_on::text as decided_on,
      left(d.decision, ${maxChars}) as decision, left(d.reason, ${maxChars}) as reason
    from project_decisions d join projects p on p.id = d.project_id
    where p.status <> 'archived'
    order by d.decided_on desc, d.created_at desc, d.id desc limit ${limit}`;
}
