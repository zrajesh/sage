/** Task contracts shared by the API and the interface (TSK-1 to TSK-5, TSK-8). Decisions: ADR-031. */
import * as z from "zod/mini";

export const TASK_STATUS_VALUES = [
  "inbox",
  "planned",
  "in_progress",
  "blocked",
  "completed",
  "cancelled",
  "archived",
] as const;
export const TASK_PRIORITY_VALUES = ["low", "medium", "high"] as const;
export const TASK_VIEW_VALUES = ["inbox", "today", "upcoming", "in_progress", "completed"] as const;
/** The five screen views plus "open": every task that still needs work (project tab, pickers). */
export const TASK_LIST_VIEW_VALUES = [...TASK_VIEW_VALUES, "open"] as const;

const isoDate = z.iso.date();

export const taskItemSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string(),
  status: z.enum(TASK_STATUS_VALUES),
  priority: z.enum(TASK_PRIORITY_VALUES),
  projectId: z.nullable(z.uuid()),
  /** Null when the task has no project; the name is read with the task, never stored twice. */
  projectName: z.nullable(z.string()),
  parentId: z.nullable(z.uuid()),
  scheduledOn: z.nullable(isoDate),
  dueDate: z.nullable(isoDate),
  /** Open and due before the owner's today (TSK-8). */
  isOverdue: z.boolean(),
  /** Tasks this one depends on that are not completed or cancelled yet. */
  openDependencies: z.int().check(z.nonnegative()),
  subtasks: z.object({
    total: z.int().check(z.nonnegative()),
    completed: z.int().check(z.nonnegative()),
  }),
  completedAt: z.nullable(z.iso.datetime()),
  createdAt: z.iso.datetime(),
  /** Sent back with an edit; a stale version is refused with 409 (architecture 02, section 5). */
  version: z.int().check(z.positive()),
});

export const taskListSchema = z.object({
  items: z.array(taskItemSchema),
  /** The owner's calendar day the view was computed for, in their time zone. */
  today: isoDate,
});

export const taskListQuerySchema = z.object({
  view: z._default(z.enum(TASK_LIST_VIEW_VALUES), "inbox"),
  projectId: z.optional(z.uuid()),
  priority: z.optional(z.enum(TASK_PRIORITY_VALUES)),
  /** Words the title contains, matched literally and ignoring case. */
  search: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(100))),
});

const datesInOrder = (value: {
  scheduledOn?: string | null | undefined;
  dueDate?: string | null | undefined;
}) => {
  const { scheduledOn = null, dueDate = null } = value;
  return scheduledOn === null || dueDate === null || scheduledOn <= dueDate;
};
const DATES_MESSAGE = { message: "The start date must be on or before the due date." };

export const createTaskBodySchema = z
  .object({
    title: z.string().check(z.trim(), z.minLength(1), z.maxLength(300)),
    description: z._default(z.string().check(z.trim(), z.maxLength(10000)), ""),
    status: z._default(z.enum(["inbox", "planned", "in_progress"]), "inbox"),
    priority: z._default(z.enum(TASK_PRIORITY_VALUES), "medium"),
    projectId: z._default(z.nullable(z.uuid()), null),
    /** Makes the new task a subtask; it then takes its parent's project. */
    parentId: z._default(z.nullable(z.uuid()), null),
    scheduledOn: z._default(z.nullable(isoDate), null),
    dueDate: z._default(z.nullable(isoDate), null),
  })
  .check(z.refine(datesInOrder, DATES_MESSAGE));

export const updateTaskBodySchema = z
  .extend(
    z.partial(
      z.object({
        title: z.string().check(z.trim(), z.minLength(1), z.maxLength(300)),
        description: z.string().check(z.trim(), z.maxLength(10000)),
        status: z.enum(TASK_STATUS_VALUES),
        priority: z.enum(TASK_PRIORITY_VALUES),
        projectId: z.nullable(z.uuid()),
        scheduledOn: z.nullable(isoDate),
        dueDate: z.nullable(isoDate),
      }),
    ),
    { version: z.int().check(z.positive()) },
  )
  .check(z.refine(datesInOrder, DATES_MESSAGE));

export const dependencyBodySchema = z.object({ dependsOnId: z.uuid() });

export const commentBodySchema = z.object({
  body: z.string().check(z.trim(), z.minLength(1), z.maxLength(4000)),
});

/** Most tasks one bulk change takes; a view lists at most 200. */
export const BULK_TASK_LIMIT = 200;

/** One change applied to every selected task in one transaction (design 04 section 6 bulk bar). */
export const bulkTaskChangeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("status"), status: z.enum(TASK_STATUS_VALUES) }),
  z.object({ kind: z.literal("due_date"), dueDate: z.nullable(isoDate) }),
  z.object({ kind: z.literal("project"), projectId: z.nullable(z.uuid()) }),
  z.object({ kind: z.literal("delete") }),
]);

export const bulkTaskBodySchema = z.object({
  ids: z.array(z.uuid()).check(
    z.minLength(1),
    z.maxLength(BULK_TASK_LIMIT),
    z.refine((ids) => new Set(ids).size === ids.length, { error: "Each task once." }),
  ),
  change: bulkTaskChangeSchema,
});

export const bulkTaskResultSchema = z.object({
  /** Tasks changed or deleted; a delete skips tasks that are already gone. */
  count: z.int().check(z.nonnegative()),
});

export const taskLinkSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: z.enum(TASK_STATUS_VALUES),
});

export const taskCommentSchema = z.object({
  id: z.uuid(),
  body: z.string(),
  createdAt: z.iso.datetime(),
});

export const taskEventSchema = z.object({
  id: z.uuid(),
  kind: z.string(),
  summary: z.string(),
  createdAt: z.iso.datetime(),
});

export const taskDetailSchema = z.object({
  task: taskItemSchema,
  subtasks: z.array(taskItemSchema),
  dependsOn: z.array(taskLinkSchema),
  /** Tasks that wait for this one. */
  blocks: z.array(taskLinkSchema),
  comments: z.array(taskCommentSchema),
  events: z.array(taskEventSchema),
});

/** Turns a task into a milestone of its project; the version guards against a repeated request. */
export const convertTaskBodySchema = z.object({ version: z.int().check(z.positive()) });

export const convertTaskResultSchema = z.object({ projectId: z.uuid(), milestoneId: z.uuid() });

export type TaskItem = z.infer<typeof taskItemSchema>;
export type TaskDetail = z.infer<typeof taskDetailSchema>;
export type TaskView = (typeof TASK_VIEW_VALUES)[number];
export type TaskListView = (typeof TASK_LIST_VIEW_VALUES)[number];
export type TaskListQuery = z.infer<typeof taskListQuerySchema>;
export type CreateTaskBody = z.infer<typeof createTaskBodySchema>;
export type UpdateTaskBody = z.infer<typeof updateTaskBodySchema>;
export type BulkTaskChange = z.infer<typeof bulkTaskChangeSchema>;
export type BulkTaskBody = z.infer<typeof bulkTaskBodySchema>;
export type ConvertTaskBody = z.infer<typeof convertTaskBodySchema>;
export type ConvertTaskResult = z.infer<typeof convertTaskResultSchema>;
