"use client";
/**
 * Task sheet (design 04, section 6): opens on a task row and saves each change on its own with a
 * "Saved" indicator. Holds the fields, subtasks, dependencies, comments and history, and the
 * Duplicate, Archive and Delete actions. Mounted only while open, so each opening loads fresh.
 */
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Sheet } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import type { ProjectItem } from "@/contracts/projects";
import type { TaskDetail } from "@/contracts/tasks";
import { LoadView } from "@/features/shell/load-view";
import { createTask } from "./api";
import { TaskFields } from "./task-fields";
import { DependencyList, SubtaskList } from "./task-links";
import { CommentList, EventHistory } from "./task-notes";
import { useTask, type SaveState, type TaskSheetActions } from "./use-task";

const SAVE_TEXT: Record<SaveState, string> = {
  idle: "",
  saving: "Saving…",
  saved: "Saved",
  failed: "Not saved",
};

function SheetActions(props: {
  detail: TaskDetail;
  actions: TaskSheetActions;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { detail, actions, onClose, onChanged } = props;
  const toast = useToast();
  const [isConfirming, setConfirming] = useState(false);
  const { task, subtasks } = detail;
  const { title, description, priority, projectId, parentId, dueDate, scheduledOn } = task;
  const duplicate = async () => {
    const result = await createTask({
      title: `${title} (copy)`.slice(0, 300),
      ...{ description, priority, projectId, parentId, dueDate, scheduledOn },
    });
    onChanged();
    if (result.kind === "saved") {
      toast({ tone: "success", title: "Task duplicated" });
      return;
    }
    const { message } = result;
    toast({ tone: "danger", title: message });
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" onClick={() => void duplicate()}>
        Duplicate
      </Button>
      {task.status === "archived" ? null : (
        <Button size="sm" onClick={() => void actions.edit({ status: "archived" })}>
          Archive
        </Button>
      )}
      <Button
        size="sm"
        variant="destructive-ghost"
        onClick={() => {
          setConfirming(true);
        }}
      >
        Delete
      </Button>
      <ConfirmDialog
        open={isConfirming}
        onClose={() => {
          setConfirming(false);
        }}
        title="Delete this task?"
        description={
          subtasks.length > 0
            ? `Its ${subtasks.length} subtasks, comments and history are deleted too.`
            : "Its comments and history are deleted too."
        }
        confirmLabel="Delete task"
        onConfirm={() => {
          setConfirming(false);
          void actions.remove().then((isDeleted) => {
            if (isDeleted) {
              toast({ title: "Task deleted" });
              onClose();
            }
          });
        }}
      />
    </div>
  );
}

function SheetBody(props: {
  detail: TaskDetail;
  projects: readonly ProjectItem[];
  actions: TaskSheetActions;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { detail, projects, actions, onClose, onChanged } = props;
  const { task, subtasks, comments, events } = detail;
  return (
    <div className="flex flex-col gap-5">
      <p aria-live="polite" className="h-5 text-sm text-muted">
        {SAVE_TEXT[actions.saveState]}
      </p>
      <TaskFields task={task} projects={projects} actions={actions} />
      {task.parentId === null ? <SubtaskList subtasks={subtasks} actions={actions} /> : null}
      <DependencyList detail={detail} actions={actions} />
      <CommentList comments={comments} actions={actions} />
      <EventHistory events={events} />
      <SheetActions detail={detail} actions={actions} onClose={onClose} onChanged={onChanged} />
    </div>
  );
}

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
        <SheetBody
          detail={detail}
          projects={projects}
          actions={actions}
          onClose={onClose}
          onChanged={onChanged}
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
