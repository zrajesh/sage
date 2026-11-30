/**
 * Tasks from conversation (TSK-6, TSK-7). Responsibility: the `tasks.create` chat tool. The model
 * names the title, a project name and the timeframe in the owner's own words; this code keeps the
 * timeframe only when those words are in the owner's message, resolves dates by fixed rules in the
 * owner's time zone, links a project only by an existing name, and creates the task once per owner
 * message (a repeat returns the stored task). Nothing here is written from the model's prose.
 * Public: CHAT_TASK_TOOL_ID, chatTaskInputSchema, chatTaskTool(run), createTaskFromChat(tx, input).
 * Decisions: ADR-035.
 */
import { z } from "zod";
import { defineTool } from "@/server/modules/tools/service";
import type { Tx } from "@/server/platform/db/tx";
import {
  beginIdempotent,
  completeIdempotent,
  hashRequest,
} from "@/server/platform/http/idempotency";
import * as repository from "./repository";
import { resolveTimeframe } from "./timeframe";

export const CHAT_TASK_TOOL_ID = "tasks.create";

export const chatTaskInputSchema = z.object({
  title: z.string().trim().min(1).max(300),
  project: z.string().trim().max(200).nullish(),
  timeframe: z.string().trim().max(100).nullish(),
});
export type ChatTaskInput = z.infer<typeof chatTaskInputSchema>;

const isoDay = z.iso.date();

export const chatTaskResultSchema = z.object({
  taskId: z.uuid(),
  title: z.string(),
  projectName: z.string().nullable(),
  scheduledOn: isoDay.nullable(),
  dueDate: isoDay.nullable(),
  /** "unclear" keeps the owner's phrase so the reply can ask for the date (TSK-7). */
  timeframe: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("none") }),
    z.object({ kind: z.literal("dates") }),
    z.object({ kind: z.literal("unclear"), phrase: z.string() }),
  ]),
  isRepeat: z.boolean(),
});
export type ChatTaskResult = z.infer<typeof chatTaskResultSchema>;

type Timeframe = ChatTaskResult["timeframe"];
type Dates = { scheduledOn: string | null; dueDate: string | null };

const normalized = (text: string) =>
  text
    .toLowerCase()
    .replace(/[.,!?;:"“”]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** The owner's words only: a timeframe the message does not contain is dropped, never used. */
function ownWords(phrase: string | null | undefined, ownerText: string): string | undefined {
  const words = normalized(phrase ?? "");
  if (words === "") return undefined;
  return ` ${normalized(ownerText)} `.includes(` ${words} `) ? words : undefined;
}

function timeframeFor(
  words: string | undefined,
  today: string,
  original: string | null | undefined,
): { timeframe: Timeframe } & Dates {
  const resolved = words === undefined ? undefined : resolveTimeframe(words, today);
  if (resolved === undefined) {
    return { timeframe: { kind: "none" }, scheduledOn: null, dueDate: null };
  }
  if (resolved.kind === "unclear") {
    // Quoted back as the owner wrote it, not lower-cased.
    const phrase = (original ?? "").trim();
    return { timeframe: { kind: "unclear", phrase }, scheduledOn: null, dueDate: null };
  }
  const { scheduledOn, dueDate } = resolved;
  return { timeframe: { kind: "dates" }, scheduledOn, dueDate };
}

/** Exactly one of the owner's projects with this name (ignoring case), or none. */
async function projectNamed(
  tx: Tx,
  name: string | null | undefined,
): Promise<{ id: string; name: string } | undefined> {
  const wanted = (name ?? "").trim();
  if (wanted === "") return undefined;
  const rows = await tx<{ id: string; name: string }[]>`
    select id, name from projects
    where lower(name) = lower(${wanted}) and status <> 'archived'
    limit 2`;
  return rows.length === 1 ? rows[0] : undefined;
}

async function storedResult(tx: Tx, taskId: string, timeframe: Timeframe): Promise<ChatTaskResult> {
  const row = await repository.findTask(tx, taskId);
  if (row === undefined) throw new Error("chat_task_missing");
  const { title, project_id, scheduled_on, due_date } = row;
  const [project] =
    project_id === null
      ? []
      : await tx<{ name: string }[]>`select name from projects where id = ${project_id}`;
  const hasDates = due_date !== null;
  return {
    taskId,
    title,
    projectName: project?.name ?? null,
    scheduledOn: scheduled_on,
    dueDate: due_date,
    timeframe: hasDates ? { kind: "dates" } : timeframe,
    isRepeat: false,
  };
}

export async function createTaskFromChat(
  tx: Tx,
  input: { userId: string; messageId: string; ownerText: string; args: ChatTaskInput },
): Promise<ChatTaskResult> {
  const { userId, messageId, ownerText, args } = input;
  const { title, project, timeframe: phrase } = args;
  const key = `chat-task:${messageId}`;
  // One task per owner message, whatever the model says when asked again.
  const requestHash = hashRequest([CHAT_TASK_TOOL_ID]);
  const today = await repository.ownerToday(tx);
  const { timeframe, scheduledOn, dueDate } = timeframeFor(
    ownWords(phrase, ownerText),
    today,
    phrase,
  );
  const start = await beginIdempotent(tx, { userId, key, requestHash });
  if (start.kind === "replay") {
    const { response } = start;
    const { id } = z.object({ id: z.uuid() }).parse(response);
    return { ...(await storedResult(tx, id, timeframe)), isRepeat: true };
  }
  const projectId = (await projectNamed(tx, project))?.id ?? null;
  const taskId = await repository.insertTask(tx, {
    userId,
    projectId,
    parentId: null,
    title,
    description: "",
    status: dueDate === null ? "inbox" : "planned",
    priority: "medium",
    scheduledOn,
    dueDate,
  });
  await repository.insertEvent(tx, {
    userId,
    taskId,
    kind: "task_created",
    summary: "Task created from chat.",
  });
  await completeIdempotent(tx, {
    userId,
    key,
    requestHash,
    statusCode: 201,
    response: { id: taskId },
  });
  return await storedResult(tx, taskId, timeframe);
}

export function chatTaskTool(run: (args: ChatTaskInput) => Promise<ChatTaskResult>) {
  return defineTool({
    id: CHAT_TASK_TOOL_ID,
    version: 1,
    description:
      "Create one task for the owner when they ask for one. Give the title; the project name only " +
      "if the owner named one of their projects; the timeframe exactly in the owner's words " +
      '(for example "this weekend"), never as a date you worked out. Leave out what they did not say.',
    input: chatTaskInputSchema,
    output: chatTaskResultSchema,
    risk: "internal_write",
    timeoutMs: 10_000,
    outputTrust: "trusted",
    hasEgress: false,
    effect: "none",
    execute: (args) => run(args),
  });
}
