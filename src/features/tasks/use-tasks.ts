"use client";
/**
 * Task list state. Responsibility: load one view with its filters and run task writes, reloading
 * after each and telling the owner in a toast when one fails. Delete is confirmed by the caller. Completing offers Undo (design 05,
 * reversible internal change). Public: useTasks, type TaskActions.
 */
import { useCallback, useMemo, useState } from "react";
import { useToast } from "@/components/ui/toast";
import type { CreateTaskBody, TaskItem, TaskListQuery } from "@/contracts/tasks";
import { useInitialLoad } from "@/features/shell/use-load";
import {
  createTask,
  deleteTask,
  fetchTasks,
  updateTask,
  type TaskList,
  type TaskWrite,
} from "./api";
import { useWriteQueue } from "./use-write-queue";

export type TaskActions = {
  /** Creates a task; resolves to its ID, or undefined when it failed (already told in a toast). */
  create: (body: Partial<CreateTaskBody>) => Promise<string | undefined>;
  setCompleted: (task: TaskItem, isCompleted: boolean) => Promise<boolean>;
  /** Deletes a task after the owner confirmed it; resolves to true when it was deleted. */
  remove: (task: TaskItem) => Promise<boolean>;
  reload: () => Promise<void>;
};

/**
 * `isHidden` while the board shows instead of the list: the list then loads nothing. `initial` is
 * the list the page loaded on the server for the first view without filters (ADR-146).
 */
export function useTasks(
  query: TaskListQuery & { isHidden?: boolean; initial?: TaskList | undefined },
) {
  const toast = useToast();
  const { view: taskView, projectId, priority, isHidden = false, initial } = query;
  const load = useCallback(
    () => fetchTasks({ view: taskView, projectId, priority }),
    [taskView, projectId, priority],
  );
  const { view, reload } = useInitialLoad(load, initial, { isEnabled: !isHidden });
  const [isBusy, setBusy] = useState(false);
  const { enqueue, versionOf, noteWrite } = useWriteQueue();
  const run = useCallback(
    async (work: () => Promise<TaskWrite>): Promise<TaskWrite> => {
      setBusy(true);
      const result = await enqueue(work);
      setBusy(false);
      if (result.kind === "failed") {
        const { message } = result;
        toast({ tone: "danger", title: message });
      }
      await reload();
      return result;
    },
    [enqueue, reload, toast],
  );
  /** Sets a status with the newest version known when the queued write starts. */
  const setStatus = useCallback(
    async (input: { id: string; status: TaskItem["status"]; version: number }) => {
      const { id, status, version } = input;
      const result = await updateTask(id, { status, version: versionOf(id, version) });
      noteWrite(id, result);
      return result;
    },
    [noteWrite, versionOf],
  );
  const setCompleted = useCallback(
    async (task: TaskItem, isCompleted: boolean): Promise<boolean> => {
      const { id, title, status, version } = task;
      const next = isCompleted ? "completed" : "planned";
      const result = await run(() => setStatus({ id, status: next, version }));
      if (result.kind === "saved" && isCompleted) {
        toast({
          title: `Completed: ${title}`,
          action: {
            label: "Undo",
            run: () => void run(() => setStatus({ id, status, version })),
          },
        });
      }
      return result.kind === "saved";
    },
    [run, setStatus, toast],
  );
  const create = useCallback(
    async (body: Partial<CreateTaskBody>) => {
      const result = await run(() => createTask(body));
      if (result.kind === "failed") return undefined;
      const { id } = result;
      return id;
    },
    [run],
  );
  const remove = useCallback(
    async (task: TaskItem) => {
      const { id, title } = task;
      const result = await run(() => deleteTask(id));
      if (result.kind === "saved") toast({ tone: "success", title: `Deleted: ${title}` });
      return result.kind === "saved";
    },
    [run, toast],
  );
  const actions: TaskActions = useMemo(
    () => ({ create, setCompleted, remove, reload }),
    [create, setCompleted, remove, reload],
  );
  return { view, actions, isBusy };
}
