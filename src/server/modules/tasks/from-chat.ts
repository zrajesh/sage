/**
 * Tasks from conversation (TSK-6, TSK-7). Responsibility: the `tasks.create` chat tool. The model
 * names the title, a project name and the timeframe in the owner's own words; this code keeps the
 * timeframe only when those words are in the owner's message, resolves dates by fixed rules in the
 * owner's time zone, links a project only by an existing name, and creates the task once per owner
 * call of an owner message (a repeat returns the stored task). Nothing here is written from the
 * model's prose. Whether the owner asked for a task is read from their own words (asksForTask), never
 * from the model; a task made in a run that read documents is marked in its history.
 * Public: CHAT_TASK_TOOL_ID, chatTaskInputSchema, chatTaskTool(run), createTaskFromChat(tx, input),
 * asksForTask(ownerText).
 * Decisions: ADR-035.
 */
import * as z from "zod/mini";
import { defineTool } from "@/server/modules/tools/service";
import { ownerToday } from "@/server/modules/access/service";
import { projectNamed, projectNames } from "@/server/modules/projects/service";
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
  title: z.string().check(z.trim(), z.minLength(1), z.maxLength(300)),
  project: z.nullish(z.string().check(z.trim(), z.maxLength(200))),
  timeframe: z.nullish(z.string().check(z.trim(), z.maxLength(100))),
});
export type ChatTaskInput = z.infer<typeof chatTaskInputSchema>;

const isoDay = z.iso.date();

/** Words with which an owner asks for a task or reminder (TSK-6). Matched on their message only. */
const TASK_REQUEST =
  /\b(tasks?|to-?dos?|remind(er|ers)?|remember to|don'?t (let me )?forget|note to self|on my list|to my list)\b/i;
/** Share of a title's words that must come from the owner's message for it to be their request. */
const OWN_TITLE_SHARE = 0.6;

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3);

/**
 * True when the owner's own message asks for this task: it uses task words, or the title is mostly
 * the owner's own words ("Review the onboarding flow this weekend"). A title taken from a document
 * is neither, so documents and the model cannot make it true.
 */
export function asksForTask(ownerText: string, title?: unknown): boolean {
  if (TASK_REQUEST.test(ownerText)) return true;
  if (typeof title !== "string") return false;
  const titleWords = wordsOf(title);
  if (titleWords.length === 0) return false;
  const own = new Set(wordsOf(ownerText));
  const shared = titleWords.filter((word) => own.has(word)).length;
  return shared / titleWords.length >= OWN_TITLE_SHARE;
}

const createdTaskSchema = z.object({
  taskId: z.uuid(),
  title: z.string(),
  projectName: z.nullable(z.string()),
  scheduledOn: z.nullable(isoDay),
  dueDate: z.nullable(isoDay),
  /** "unclear" keeps the owner's phrase so the reply can ask for the date (TSK-7). */
  timeframe: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("none") }),
    z.object({ kind: z.literal("dates") }),
    z.object({ kind: z.literal("unclear"), phrase: z.string() }),
  ]),
  isRepeat: z.boolean(),
});
export type CreatedChatTask = z.infer<typeof createdTaskSchema>;
/** A retry of a call whose task the owner has deleted since: nothing is added again. */
const deletedTaskSchema = z.object({ deletedSince: z.literal(true), title: z.string() });
export const chatTaskResultSchema = z.union([createdTaskSchema, deletedTaskSchema]);
export type ChatTaskResult = z.infer<typeof chatTaskResultSchema>;

type Timeframe = CreatedChatTask["timeframe"];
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
async function namedProject(
  tx: Tx,
  name: string | null | undefined,
): Promise<{ id: string; name: string } | undefined> {
  const wanted = (name ?? "").trim();
  return wanted === "" ? undefined : await projectNamed(tx, wanted);
}

async function storedResult(
  tx: Tx,
  taskId: string,
  timeframe: Timeframe,
): Promise<CreatedChatTask | undefined> {
  const row = await repository.findTask(tx, taskId);
  if (row === undefined) return undefined;
  const { title, project_id, scheduled_on, due_date } = row;
  const projectName =
    project_id === null ? undefined : (await projectNames(tx, [project_id])).get(project_id);
  const hasDates = due_date !== null;
  return {
    taskId,
    title,
    projectName: projectName ?? null,
    scheduledOn: scheduled_on,
    dueDate: due_date,
    timeframe: hasDates ? { kind: "dates" } : timeframe,
    isRepeat: false,
  };
}

export async function createTaskFromChat(
  tx: Tx,
  input: {
    userId: string;
    /** One key per tool call of an owner message, so asking again repeats nothing. */
    key: string;
    ownerText: string;
    args: ChatTaskInput;
    /** The reply read document passages: the task's history says so (security rule 1). */
    isTainted: boolean;
  },
): Promise<ChatTaskResult> {
  const { userId, key, ownerText, args, isTainted } = input;
  const { title, project, timeframe: phrase } = args;
  // One task per call of an owner message, whatever the model says when asked again.
  const requestHash = hashRequest([CHAT_TASK_TOOL_ID]);
  const today = await ownerToday(tx);
  const { timeframe, scheduledOn, dueDate } = timeframeFor(
    ownWords(phrase, ownerText),
    today,
    phrase,
  );
  const start = await beginIdempotent(tx, { userId, key, requestHash });
  if (start.kind === "replay") {
    const { response } = start;
    const { id } = z.object({ id: z.uuid() }).parse(response);
    const stored = await storedResult(tx, id, timeframe);
    return stored === undefined ? { deletedSince: true, title } : { ...stored, isRepeat: true };
  }
  const projectId = (await namedProject(tx, project))?.id ?? null;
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
    summary: isTainted
      ? "Task created from chat in a reply that read documents. Check the title and details."
      : "Task created from chat.",
  });
  await completeIdempotent(tx, {
    userId,
    key,
    requestHash,
    statusCode: 201,
    response: { id: taskId },
  });
  const created = await storedResult(tx, taskId, timeframe);
  if (created === undefined) throw new Error("chat_task_missing");
  return created;
}

export function chatTaskTool(
  run: (args: ChatTaskInput, idempotencyKey: string) => Promise<ChatTaskResult>,
) {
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
    permission: "tasks:write",
    retry: { attempts: 1 },
    idempotency: "required",
    audit: "outcome",
    timeoutMs: 10_000,
    outputTrust: "trusted",
    hasEgress: false,
    effect: "none",
    execute: (args, { idempotencyKey }) => run(args, idempotencyKey),
  });
}
