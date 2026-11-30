"use client";
/**
 * Board state (design 04, section 6). Responsibility: load the tasks for the board's columns (every
 * open task plus the completed ones, with the screen's filters) and move a task to a column by
 * setting its status. Moves are sent one after another with the newest version, so a second move
 * of the same card before the reload lands does not conflict. Inbox tasks are not planned yet,
 * so they stay off the board.
 * Public: useBoard, BOARD_COLUMNS, type BoardColumn.
 */
import { useCallback } from "react";
import { useToast } from "@/components/ui/toast";
import type { TaskItem } from "@/contracts/tasks";
import type { LoadResult } from "@/features/shell/load-result";
import { useLoad } from "@/features/shell/use-load";
import { fetchTasks, updateTask, type TaskList } from "./api";
import { useWriteQueue } from "./use-write-queue";

export const BOARD_COLUMNS = [
  { status: "planned", label: "Planned" },
  { status: "in_progress", label: "In progress" },
  { status: "blocked", label: "Blocked" },
  { status: "completed", label: "Completed" },
] as const;

export type BoardColumn = (typeof BOARD_COLUMNS)[number]["status"];

type Filters = { projectId?: string; priority?: TaskItem["priority"] };

async function fetchBoard(filters: Filters): Promise<LoadResult<TaskList>> {
  const [open, completed] = await Promise.all([
    fetchTasks({ view: "open", ...filters }),
    fetchTasks({ view: "completed", ...filters }),
  ]);
  if (open.kind === "failed") return open;
  if (completed.kind === "failed") return completed;
  const { value: openList } = open;
  const { value: completedList } = completed;
  const { items: openItems, today } = openList;
  const { items: completedItems } = completedList;
  return { kind: "loaded", value: { items: [...openItems, ...completedItems], today } };
}

export function useBoard(filters: Filters) {
  const toast = useToast();
  const { projectId, priority } = filters;
  const load = useCallback(
    () =>
      fetchBoard({
        ...(projectId === undefined ? {} : { projectId }),
        ...(priority === undefined ? {} : { priority }),
      }),
    [projectId, priority],
  );
  const { view, reload, update } = useLoad(load);
  const { enqueue, versionOf, noteWrite } = useWriteQueue();
  const move = useCallback(
    async (task: TaskItem, status: BoardColumn) => {
      const { id, version, status: current } = task;
      if (current === status) return;
      // The card moves at once; the reload confirms it, or puts it back if the write failed.
      update(({ items, today }) => ({
        items: items.map((item) => (item.id === id ? { ...item, status } : item)),
        today,
      }));
      const result = await enqueue(async () => {
        const write = await updateTask(id, { status, version: versionOf(id, version) });
        noteWrite(id, write);
        return write;
      });
      if (result.kind === "failed") {
        const { message } = result;
        toast({ tone: "danger", title: message });
      }
      await reload();
    },
    [enqueue, noteWrite, reload, toast, update, versionOf],
  );
  return { view, reload, move };
}
