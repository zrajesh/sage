"use client";
/**
 * One task's sheet state. Responsibility: load the task with its subtasks, links, comments and
 * history, and run its writes one after another (each carrying the newest version, so quick
 * successive edits never conflict with each other): each reloads the task, tells the list to
 * refresh, and drives the "Saving… / Saved" indicator. A refused dependency comes back as a message for inline display.
 * Public: useTask, type TaskSheetActions, type SaveState.
 */
import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/toast";
import type { CreateTaskBody, TaskDetail, TaskItem, UpdateTaskBody } from "@/contracts/tasks";
import { loadedValue, useLoad } from "@/features/shell/use-load";
import {
  addComment,
  addDependency,
  convertToMilestone,
  createTask,
  deleteTask,
  fetchTask,
  removeDependency,
  updateTask,
  type TaskWrite,
} from "./api";
import { useWriteQueue } from "./use-write-queue";

export type SaveState = "idle" | "saving" | "saved" | "failed";

export type TaskSheetActions = {
  saveState: SaveState;
  edit: (fields: Omit<UpdateTaskBody, "version">) => Promise<boolean>;
  addSubtask: (title: string) => Promise<boolean>;
  setSubtaskDone: (subtask: TaskItem, isDone: boolean) => Promise<boolean>;
  /** Resolves to undefined when added, or the reason it was refused (a loop, for example). */
  waitFor: (dependsOnId: string) => Promise<string | undefined>;
  stopWaitingFor: (dependsOnId: string) => Promise<boolean>;
  comment: (body: string) => Promise<boolean>;
  remove: () => Promise<boolean>;
  /** Turns the task into a milestone of its project and archives it (ADR-034). */
  convert: () => Promise<boolean>;
  /** Creates a copy of the task ("… (copy)") in the same project and parent. */
  duplicate: () => Promise<boolean>;
};

/** The new task a Duplicate creates: the same fields, the title marked as a copy. */
function copyOf(task: TaskDetail["task"]): Partial<CreateTaskBody> {
  const { title, description, priority, projectId, parentId, dueDate, scheduledOn } = task;
  const copyTitle = `${title} (copy)`.slice(0, 300);
  return { title: copyTitle, description, priority, projectId, parentId, dueDate, scheduledOn };
}

export function useTask(taskId: string, onChanged: () => void) {
  const toast = useToast();
  const load = useCallback(() => fetchTask(taskId), [taskId]);
  const { view, reload } = useLoad(load);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const { enqueue, versionOf, noteWrite } = useWriteQueue();
  const loadedVersion = loadedValue(view)?.task.version ?? 0;
  /** Read when the queued write starts, not when it was asked for. */
  const versionNow = () => versionOf(taskId, loadedVersion);
  const run = async (
    work: () => Promise<TaskWrite>,
    options: { isQuiet?: boolean; shouldReload?: boolean } = {},
  ): Promise<TaskWrite> => {
    const { isQuiet = false, shouldReload = true } = options;
    setSaveState("saving");
    const result = await enqueue(work);
    setSaveState(result.kind === "saved" ? "saved" : "failed");
    if (result.kind === "failed" && !isQuiet) {
      const { message } = result;
      toast({ tone: "danger", title: message });
    }
    if (shouldReload) await reload();
    onChanged();
    return result;
  };
  const saved = (result: TaskWrite) => result.kind === "saved";
  const actions: TaskSheetActions = {
    saveState,
    edit: async (fields) =>
      saved(
        await run(async () => {
          const result = await updateTask(taskId, { ...fields, version: versionNow() });
          noteWrite(taskId, result);
          return result;
        }),
      ),
    addSubtask: async (title) =>
      saved(await run(() => createTask({ title, parentId: taskId, status: "planned" }))),
    setSubtaskDone: async ({ id, version: subVersion }, isDone) =>
      saved(
        await run(() =>
          updateTask(id, {
            status: isDone ? "completed" : "planned",
            version: versionOf(id, subVersion),
          }).then((result) => {
            noteWrite(id, result);
            return result;
          }),
        ),
      ),
    waitFor: async (dependsOnId) => {
      const result = await run(() => addDependency(taskId, dependsOnId), { isQuiet: true });
      if (result.kind === "saved") return undefined;
      const { message } = result;
      return message;
    },
    stopWaitingFor: async (dependsOnId) =>
      saved(await run(() => removeDependency(taskId, dependsOnId))),
    comment: async (body) => saved(await run(() => addComment(taskId, body))),
    remove: async () => saved(await run(() => deleteTask(taskId), { shouldReload: false })),
    convert: async () =>
      saved(
        await run(async () => {
          const result = await convertToMilestone(taskId, versionNow());
          return result.kind === "saved" ? { kind: "saved", id: taskId, version: null } : result;
        }),
      ),
    duplicate: async () => {
      const loaded = loadedValue(view);
      if (loaded === undefined) return false;
      const body = copyOf(loaded.task);
      return saved(await run(() => createTask(body), { shouldReload: false }));
    },
  };
  return { view, actions, reload };
}
