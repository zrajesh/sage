"use client";
/**
 * Tasks screen header (design 04 section 6, design 06 section 3): the title with the refreshing
 * indicator, `primary sm` "New task" on wider screens, the 56 px floating New task button on
 * phones, the New task dialog's open state (`C`), and the "Task created" toast.
 * Public: TasksHeader, NewTaskFab, useNewTaskDialog, useCreateWithToast.
 */
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { RefreshIndicator } from "@/features/shell/load-view";
import { Icon } from "@/features/shell/icon";
import { useNewTaskKey } from "./use-new-task-key";
import type { TaskActions, useTasks } from "./use-tasks";

/** Creates a task and offers to open it in a "Task created" toast. */
export function useCreateWithToast(
  create: TaskActions["create"],
  onView: (id: string) => void,
): TaskActions["create"] {
  const toast = useToast();
  return useCallback(
    async (body) => {
      const id = await create(body);
      if (id === undefined) return undefined;
      toast({
        tone: "success",
        title: "Task created",
        action: {
          label: "View",
          run: () => {
            onView(id);
          },
        },
      });
      return id;
    },
    [create, toast, onView],
  );
}

/** The New task dialog's open state, opened by the button or the `C` key. */
export function useNewTaskDialog() {
  const [isCreating, setCreating] = useState(false);
  const openNewTask = useCallback(() => {
    setCreating(true);
  }, []);
  const closeNewTask = useCallback(() => {
    setCreating(false);
  }, []);
  useNewTaskKey(openNewTask);
  return { isCreating, openNewTask, closeNewTask };
}

type LoadViewState = ReturnType<typeof useTasks>["view"];

export function TasksHeader(props: { view: LoadViewState; onNewTask: () => void }) {
  const { view, onNewTask } = props;
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl font-semibold">Tasks</h1>
        <RefreshIndicator view={view} />
      </div>
      {/* Phones get the floating button instead (design 06, section 3). */}
      <div className="hidden sm:block">
        <Button variant="primary" size="sm" onClick={onNewTask} aria-keyshortcuts="c">
          New task
        </Button>
      </div>
    </div>
  );
}

/** Phones: a 56 px floating "New task" button above the bottom bar, in thumb reach. */
export function NewTaskFab({ onNewTask }: { onNewTask: () => void }) {
  return (
    <button
      type="button"
      aria-label="New task"
      onClick={onNewTask}
      className="fixed right-4 bottom-[calc(64px+env(safe-area-inset-bottom))] z-10 flex size-[56px] items-center justify-center rounded-full bg-accent text-accent-fg shadow-3 hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:translate-y-px sm:hidden"
    >
      <Icon name="plus" size={24} />
    </button>
  );
}
