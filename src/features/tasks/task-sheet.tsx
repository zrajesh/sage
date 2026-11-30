"use client";
/**
 * Task sheet (design 04, section 6): opens on a task row and shows the task's detail, which saves
 * each change on its own. Mounted only while open, so each opening loads fresh. Public: TaskSheet.
 */
import { useCallback } from "react";
import { Sheet } from "@/components/ui/dialog";
import type { ProjectItem } from "@/contracts/projects";
import { LoadView } from "@/features/shell/load-view";
import { TaskDetailBody } from "./task-detail";
import { useTask } from "./use-task";

function LoadedSheet(props: {
  taskId: string;
  projects: readonly ProjectItem[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const { taskId, projects, onClose, onChanged } = props;
  const { view, actions, reload } = useTask(taskId, onChanged);
  return (
    <LoadView view={view} what="this task" onRetry={() => void reload()}>
      {(detail) => (
        <TaskDetailBody
          detail={detail}
          projects={projects}
          actions={actions}
          onGone={onClose}
          onChanged={onChanged}
          fullPageHref={`/tasks/${encodeURIComponent(taskId)}`}
        />
      )}
    </LoadView>
  );
}

export function TaskSheet(props: {
  taskId: string | undefined;
  projects: readonly ProjectItem[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const { taskId, projects, onClose, onChanged } = props;
  const close = useCallback(() => {
    onClose();
  }, [onClose]);
  return (
    <Sheet open={taskId !== undefined} onClose={close} title="Task">
      {taskId === undefined ? null : (
        <LoadedSheet
          key={taskId}
          taskId={taskId}
          projects={projects}
          onClose={close}
          onChanged={onChanged}
        />
      )}
    </Sheet>
  );
}
