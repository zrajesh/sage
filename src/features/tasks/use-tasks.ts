"use client";
/**
 * Task list state. Responsibility: load one view with its filters and run task writes, reloading
 * after each and telling the owner in a toast when one fails. Completing offers Undo (design 05,
 * reversible internal change). Public: useTasks, type TaskActions.
 */
import { useCallback, useMemo, useState } from "react";
import { useToast } from "@/components/ui/toast";
import type { CreateTaskBody, TaskItem, TaskListQuery } from "@/contracts/tasks";
import { useLoad } from "@/features/shell/use-load";
import { createTask, fetchTasks, updateTask, type TaskWrite } from "./api";

export type TaskActions = {
  /** Creates a task; resolves to its ID, or undefined when it failed (already told in a toast). */
  create: (body: Partial<CreateTaskBody>) => Promise<string | undefined>;
  setCompleted: (task: TaskItem, isCompleted: boolean) => Promise<boolean>;
  reload: () => Promise<void>;
};

export function useTasks(query: TaskListQuery) {
  const toast = useToast();
  const { view: taskView, projectId, priority } = query;
  const load = useCallback(
    () => fetchTasks({ view: taskView, projectId, priority }),
    [taskView, projectId, priority],
  );
  const { view, reload } = useLoad(load);
  const [isBusy, setBusy] = useState(false);
  const run = useCallback(
    async (work: () => Promise<TaskWrite>): Promise<TaskWrite> => {
      setBusy(true);
      const result = await work();
      setBusy(false);
      if (result.kind === "failed") {
        const { message } = result;
        toast({ tone: "danger", title: message });
      }
      await reload();
      return result;
    },
    [reload, toast],
  );
  const setCompleted = useCallback(
    async (task: TaskItem, isCompleted: boolean): Promise<boolean> => {
      const { id, title, status, version } = task;
      const next = isCompleted ? "completed" : "planned";
      const result = await run(() => updateTask(id, { status: next, version }));
      if (result.kind === "saved" && isCompleted) {
        toast({
          title: `Completed: ${title}`,
          action: {
            label: "Undo",
            // The completion raised the version by one.
            run: () => void run(() => updateTask(id, { status, version: version + 1 })),
          },
        });
      }
      return result.kind === "saved";
    },
    [run, toast],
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
  const actions: TaskActions = useMemo(
    () => ({ create, setCompleted, reload }),
    [create, setCompleted, reload],
  );
  return { view, actions, isBusy };
}
