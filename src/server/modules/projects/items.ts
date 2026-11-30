/**
 * Milestones, decisions and risks of a project (PRJ-2). Responsibility: change one item and write
 * the matching activity row in the same transaction (PRJ-3). Public: addMilestone, changeMilestone,
 * removeMilestone, recordDecision, addRisk, changeRisk. Functions take a withOwner() transaction;
 * row-level security already hides other owners' rows, so a foreign id is simply not found.
 */
import type {
  DecisionBody,
  MilestoneBody,
  RiskBody,
  UpdateMilestoneBody,
  UpdateRiskBody,
} from "@/contracts/projects";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import * as repository from "./repository";

type Owned = { userId: string; projectId: string };

async function requireProject(tx: Tx, projectId: string): Promise<void> {
  if ((await repository.lockProject(tx, projectId)) === undefined) {
    throw errors.notFound();
  }
}

export async function addMilestone(
  tx: Tx,
  input: Owned & { body: MilestoneBody },
): Promise<string> {
  const { userId, projectId, body } = input;
  const { title, dueDate } = body;
  await requireProject(tx, projectId);
  const id = await repository.insertMilestone(tx, { userId, projectId, title, dueDate });
  const due = dueDate === null ? "" : `, due ${dueDate}`;
  await repository.insertActivity(tx, {
    userId,
    projectId,
    kind: "milestone_added",
    summary: `Milestone "${title}" added${due}.`,
    subjectId: id,
  });
  return id;
}

async function ownMilestone(tx: Tx, input: Owned & { milestoneId: string }) {
  const { projectId, milestoneId } = input;
  const milestone = await repository.findMilestone(tx, milestoneId);
  if (milestone?.project_id !== projectId) {
    throw errors.notFound();
  }
  return milestone;
}

function milestoneKind(wasDone: boolean, isDone: boolean) {
  if (isDone && !wasDone) return { kind: "milestone_completed", verb: "completed" } as const;
  if (!isDone && wasDone) return { kind: "milestone_reopened", verb: "reopened" } as const;
  return { kind: "milestone_updated", verb: "updated" } as const;
}

/** An edit that changes nothing writes no activity. */
export async function changeMilestone(
  tx: Tx,
  input: Owned & { milestoneId: string; body: UpdateMilestoneBody; now: Date },
): Promise<void> {
  const { userId, projectId, milestoneId, body, now } = input;
  await requireProject(tx, projectId);
  const { title: oldTitle, due_date, completed_at } = await ownMilestone(tx, input);
  const { title = oldTitle, dueDate = due_date } = body;
  const wasDone = completed_at !== null;
  const { isCompleted = wasDone } = body;
  if (title === oldTitle && dueDate === due_date && isCompleted === wasDone) {
    return;
  }
  const completedAt = isCompleted ? (completed_at ?? now) : null;
  await repository.updateMilestone(tx, { id: milestoneId, title, dueDate, completedAt });
  const { kind, verb } = milestoneKind(wasDone, isCompleted);
  await repository.insertActivity(tx, {
    userId,
    projectId,
    kind,
    summary: `Milestone "${title}" ${verb}.`,
    subjectId: milestoneId,
  });
}

export async function removeMilestone(
  tx: Tx,
  input: Owned & { milestoneId: string },
): Promise<void> {
  const { userId, projectId, milestoneId } = input;
  await requireProject(tx, projectId);
  const { title } = await ownMilestone(tx, input);
  await repository.deleteMilestone(tx, milestoneId);
  await repository.insertActivity(tx, {
    userId,
    projectId,
    kind: "milestone_deleted",
    summary: `Milestone "${title}" removed.`,
    subjectId: milestoneId,
  });
}

/** Decisions are a log: recorded once, never edited (a changed mind is a new decision). */
export async function recordDecision(
  tx: Tx,
  input: Owned & { body: DecisionBody },
): Promise<string> {
  const { userId, projectId, body } = input;
  const { decidedOn, decision, reason, alternatives } = body;
  await requireProject(tx, projectId);
  const id = await repository.insertDecision(tx, {
    userId,
    projectId,
    decidedOn,
    decision,
    reason,
    alternatives,
  });
  await repository.insertActivity(tx, {
    userId,
    projectId,
    kind: "decision_recorded",
    summary: `Decision recorded: ${decision}`,
    subjectId: id,
  });
  return id;
}

export async function addRisk(tx: Tx, input: Owned & { body: RiskBody }): Promise<string> {
  const { userId, projectId, body } = input;
  const { title, likelihood, impact, mitigation } = body;
  await requireProject(tx, projectId);
  const id = await repository.insertRisk(tx, {
    userId,
    projectId,
    title,
    likelihood,
    impact,
    mitigation,
  });
  await repository.insertActivity(tx, {
    userId,
    projectId,
    kind: "risk_added",
    summary: `Risk "${title}" added (likelihood ${likelihood}, impact ${impact}).`,
    subjectId: id,
  });
  return id;
}

type RiskFields = Omit<repository.RiskRow, "project_id" | "id">;

function riskAfter(current: repository.RiskRow, body: UpdateRiskBody): RiskFields {
  const { title, likelihood, impact, mitigation, status } = current;
  const {
    title: newTitle = title,
    likelihood: newLikelihood = likelihood,
    impact: newImpact = impact,
    mitigation: newMitigation = mitigation,
    status: newStatus = status,
  } = body;
  return {
    title: newTitle,
    likelihood: newLikelihood,
    impact: newImpact,
    mitigation: newMitigation,
    status: newStatus,
  };
}

const RISK_FIELDS = ["title", "likelihood", "impact", "mitigation", "status"] as const;

/** An edit that changes nothing writes no activity. Closing a risk is its own event. */
export async function changeRisk(
  tx: Tx,
  input: Owned & { riskId: string; body: UpdateRiskBody },
): Promise<void> {
  const { userId, projectId, riskId, body } = input;
  await requireProject(tx, projectId);
  const current = await repository.findRisk(tx, riskId);
  if (current === undefined) {
    throw errors.notFound();
  }
  const { project_id, status: oldStatus } = current;
  if (project_id !== projectId) {
    throw errors.notFound();
  }
  const next = riskAfter(current, body);
  if (RISK_FIELDS.every((field) => next[field] === current[field])) {
    return;
  }
  await repository.updateRisk(tx, { id: riskId, ...next });
  const { title, status } = next;
  const isClosing = oldStatus === "open" && status === "closed";
  await repository.insertActivity(tx, {
    userId,
    projectId,
    kind: isClosing ? "risk_closed" : "risk_updated",
    summary: `Risk "${title}" ${isClosing ? "closed" : "updated"}.`,
    subjectId: riskId,
  });
}
