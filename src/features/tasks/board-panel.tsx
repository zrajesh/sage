"use client";
/** The Tasks screen's Board layout: loads the board with the screen's filters and shows it. */
import { useEffect, useRef } from "react";
import type { TaskItem } from "@/contracts/tasks";
import { LoadView } from "@/features/shell/load-view";
import { TaskBoard } from "./task-board";
import { useBoard } from "./use-board";

export function BoardPanel(props: {
  filters: { projectId?: string; priority?: TaskItem["priority"] };
  /** Changes whenever a task changed elsewhere (the sheet), so the board loads again. */
  changeCount: number;
  onOpen: (id: string) => void;
}) {
  const { filters, changeCount, onOpen } = props;
  const { view, reload, move } = useBoard(filters);
  const seen = useRef(changeCount);
  useEffect(() => {
    if (seen.current === changeCount) return;
    seen.current = changeCount;
    void reload();
  }, [changeCount, reload]);
  return (
    <LoadView view={view} what="the board" onRetry={() => void reload()}>
      {({ items }) => (
        <TaskBoard
          items={items}
          onOpen={onOpen}
          onMove={(task, status) => void move(task, status)}
        />
      )}
    </LoadView>
  );
}
