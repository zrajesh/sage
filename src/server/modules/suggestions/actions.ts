/**
 * What accepting a suggestion does (PRO-3, PRO-4; ADR-084). Every action stays inside Sage: it
 * creates or changes one task and never sends, drafts or changes anything outside (ACT-1, ACT-2).
 * A deadline at risk makes its task high priority; the other kinds add a task for today.
 * Public: actOn, isLowRisk.
 */
import * as z from "zod/mini";
import { evidenceSchema, type SuggestionKind } from "@/contracts/suggestions";
import { ownerToday } from "@/server/modules/access/service";
import { createTask, getTaskDetail, updateTaskFields } from "@/server/modules/tasks/service";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import type { SuggestionRow } from "./repository";

/**
 * Kinds Sage may accept on its own under the "act on low-risk internal items" level: each only
 * adds a task or raises a priority. Nothing here is an external or sensitive action, which always
 * needs approval whatever the level.
 */
const LOW_RISK: ReadonlySet<SuggestionKind> = new Set([
  "deadline_at_risk",
  "inactive_project",
  "unanswered_mail",
  "topic_changed",
]);

export function isLowRisk(kind: SuggestionKind): boolean {
  return LOW_RISK.has(kind);
}

/** The first evidence item's label: the project name, the mail subject or the report title. */
function firstLabel(row: SuggestionRow): string {
  const { success, data } = z.array(evidenceSchema).safeParse(row.evidence);
  return success ? (data[0]?.label ?? "") : "";
}

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

async function raisePriority(tx: Tx, input: { userId: string; row: SuggestionRow }) {
  const { userId, row } = input;
  const { task } = await getTaskDetail(tx, row.subject_key).catch(() => {
    throw errors.conflict("subject_gone", "That task no longer exists.");
  });
  const { version, status } = task;
  await updateTaskFields(tx, {
    userId,
    id: task.id,
    body: { version, priority: "high", ...(status === "inbox" ? { status: "planned" } : {}) },
  });
  return task.id;
}

type NewTask = { title: string; description: string; projectId: string | null };

function taskFor(kind: Exclude<SuggestionKind, "deadline_at_risk">, row: SuggestionRow): NewTask {
  const label = firstLabel(row);
  const { reason, subject_key: subjectKey, title } = row;
  if (kind === "inactive_project") {
    return {
      title: clip(`Choose the next step for "${label}"`, 300),
      description: reason,
      projectId: subjectKey,
    };
  }
  if (kind === "unanswered_mail") {
    return { title: clip(title, 300), description: `Mail: ${label}`, projectId: null };
  }
  const topic = label.replace(/^Report: /u, "");
  return {
    title: clip(`Read the new sources on "${topic}"`, 300),
    description: reason,
    projectId: null,
  };
}

/** Performs the suggestion's action and returns the task it created or changed. */
export async function actOn(
  tx: Tx,
  input: { userId: string; row: SuggestionRow },
): Promise<string> {
  const { userId, row } = input;
  const { kind } = row;
  if (kind === "deadline_at_risk") {
    return await raisePriority(tx, { userId, row });
  }
  const { title, description, projectId } = taskFor(kind, row);
  return await createTask(tx, {
    userId,
    body: {
      ...{ title, description, status: "planned", priority: "medium", projectId },
      ...{ parentId: null, scheduledOn: await ownerToday(tx), dueDate: null },
    },
  });
}
