/**
 * Chat tools. Responsibility: the tools a chat reply may call (today `tasks.create`, TSK-6), run
 * through the tool executor, and turned into a tool block and a confirmation written from the
 * stored record, never from the model's text (ADR-035). An unclear timeframe ends in a question
 * (TSK-7). Whether the owner asked for a task comes from their own message, never from the model: in
 * a reply that read documents, a task the owner did not ask for is refused (security rule 1, ACT-5).
 * Each call of a reply has its own idempotency key, so two tasks asked for at once are both made.
 * Public: chatTools(input), confirmationFor(result), projectsData(names).
 */
import { z } from "zod";
import type { ToolBlock } from "@/contracts/chat";
import {
  asksForTask,
  CHAT_TASK_TOOL_ID,
  chatTaskResultSchema,
  chatTaskTool,
  createTaskFromChat,
  type ChatTaskResult,
  type CreatedChatTask,
} from "@/server/modules/tasks/service";
import {
  createPostgresExecutor,
  createRegistry,
  type ToolOutcome,
} from "@/server/modules/tools/service";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { neutralizeTags } from "@/server/platform/llm/delimit";
import type { ToolCall, ToolDefinition } from "@/server/platform/llm/types";

export type ToolRun = { block: ToolBlock; text: string };

const dayFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const dayName = (day: string) => dayFormat.format(new Date(`${day}T00:00:00Z`));

/** Markdown characters in a title are shown as written, not as formatting or links. */
const plain = (text: string) => text.replace(/[\\`*_[\]<>#|~]/g, (char) => `\\${char}`);

function whenText({ scheduledOn, dueDate }: CreatedChatTask): string {
  if (dueDate === null) return "";
  if (scheduledOn === null || scheduledOn === dueDate) return `, due ${dayName(dueDate)}`;
  return `, for ${dayName(scheduledOn)} to ${dayName(dueDate)}`;
}

export function confirmationFor(result: ChatTaskResult): string {
  if ("deletedSince" in result) {
    return (
      `The task "${plain(result.title)}" was added for this message earlier and has since been ` +
      "deleted, so I did not add it again. Ask in a new message if you want it back."
    );
  }
  const { title, projectName, timeframe, isRepeat } = result;
  const project = projectName === null ? "" : ` in ${plain(projectName)}`;
  const lead = isRepeat ? "This task was already added" : "Added the task";
  const base = `${lead}: "${plain(title)}"${project}${whenText(result)}.`;
  if (timeframe.kind === "dates") return base;
  if (timeframe.kind === "none") return `${base} No date is set.`;
  const { phrase } = timeframe;
  return (
    `${base} I did not set a date, because "${plain(phrase)}" does not name one ` +
    "clear day. When should it be done?"
  );
}

const NOT_CREATED: Record<Exclude<ToolOutcome["status"], "ok">, string> = {
  unknown_tool: "Sage could not create the task. Add it on the Tasks screen instead.",
  invalid_input: "Sage could not create the task: the request was incomplete. Try saying it again.",
  denied: "Task not created: creating tasks from chat is switched off.",
  refused: "Task not created: you did not ask for a task, and the request came from a document.",
  needs_approval: "Task not created: creating tasks from chat is set to ask first.",
  failed: "Sage could not create the task. Try again, or add it on the Tasks screen.",
  outcome_unknown: "Sage could not tell whether the task was created. Check the Tasks screen.",
};

function blockFor(outcome: ToolOutcome, durationMs: number): ToolRun {
  const base = { toolId: CHAT_TASK_TOOL_ID, durationMs, isExternal: false };
  const { status } = outcome;
  if (status !== "ok") {
    const text = NOT_CREATED[status];
    const blockStatus = status === "denied" ? "refused" : status;
    return {
      block: {
        ...base,
        status:
          blockStatus === "needs_approval" || blockStatus === "refused" ? blockStatus : "failed",
        target: null,
        summary: text,
        link: null,
      },
      text,
    };
  }
  const result = chatTaskResultSchema.parse(outcome.output);
  const text = confirmationFor(result);
  const { title } = result;
  if ("deletedSince" in result) {
    const summary = "Task added earlier, since deleted. Not added again.";
    return { block: { ...base, status: "succeeded", target: title, summary, link: null }, text };
  }
  const { taskId, projectName, isRepeat } = result;
  const where = projectName === null ? " in the inbox" : ` in ${projectName}`;
  const summary = `Task ${isRepeat ? "already existed" : "created"}${where}${whenText(result) || ", no date"}.`;
  return {
    block: {
      ...base,
      status: "succeeded",
      target: title,
      summary,
      link: { kind: "task", id: taskId },
    },
    text,
  };
}

/** The owner's own project names, as delimited data the model may match a project against. */
export function projectsData(names: readonly string[]): string {
  if (names.length === 0) return "";
  const lines = names.map((name) => `- ${neutralizeTags(name, ["projects"])}`).join("\n");
  return (
    "The owner's projects. Use a name from this list, exactly as written, when the owner " +
    `names one of them for a task:\n<projects>\n${lines}\n</projects>`
  );
}

const argumentsSchema = z.record(z.string(), z.unknown());

/** The title the model gave, if any, to check against the owner's words. */
const titleOf = (rawInput: unknown): unknown => {
  const { success, data } = argumentsSchema.safeParse(rawInput);
  return success ? data.title : undefined;
};

export function chatTools(input: {
  db: Db;
  userId: string;
  runId: string;
  messageId: string;
  ownerText: string;
}): {
  definitions: ToolDefinition[];
  run: (call: ToolCall, isTainted?: boolean) => Promise<ToolRun>;
} {
  const { db, userId, runId, messageId, ownerText } = input;
  const toolFor = (isTainted: boolean) =>
    chatTaskTool((args, key) =>
      withOwner(db, userId, (tx) =>
        createTaskFromChat(tx, { userId, key, ownerText, args, isTainted }),
      ),
    );
  const executorFor = (isTainted: boolean) =>
    createPostgresExecutor({ db, registry: createRegistry([toolFor(isTainted)]) });
  const tool = toolFor(false);
  let callIndex = 0;
  const { id: name, description } = tool;
  const definitions: ToolDefinition[] = [
    {
      name,
      description,
      parameters: argumentsSchema.parse(
        z.toJSONSchema(
          z.object({
            title: z.string().describe("A short task title in the owner's words"),
            project: z
              .string()
              .optional()
              .describe("One of the owner's project names, if they named it"),
            timeframe: z.string().optional().describe("When, exactly as the owner said it"),
          }),
        ),
      ),
    },
  ];
  return {
    definitions,
    run: async ({ name, arguments: rawInput }, isTainted = false) => {
      const started = Date.now();
      const idempotencyKey = `chat-task:${messageId}:${String(callIndex)}`;
      callIndex += 1;
      const outcome = await executorFor(isTainted).execute({
        userId,
        runId,
        toolId: name,
        rawInput,
        idempotencyKey,
        isTainted,
        explicitRequest: asksForTask(ownerText, titleOf(rawInput)),
      });
      return blockFor(outcome, Date.now() - started);
    },
  };
}
