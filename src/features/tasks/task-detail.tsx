"use client";
/**
 * A task's detail (design 04, section 6): the body shared by the task sheet and the full task page.
 * Holds the fields, subtasks, dependencies, comments and history, the "Saved" indicator, and the
 * Duplicate, Convert to project milestone, Archive and Delete actions. Public: TaskDetailBody.
 */
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import type { ProjectItem } from "@/contracts/projects";
import type { TaskDetail } from "@/contracts/tasks";
import { Icon } from "@/features/shell/icon";
import { createTask } from "./api";
import { TaskFields } from "./task-fields";
import { DependencyList, SubtaskList } from "./task-links";
import { CommentList, EventHistory } from "./task-notes";
import type { SaveState, TaskSheetActions } from "./use-task";

const SAVE_TEXT: Record<SaveState, string> = {
  idle: "",
  saving: "Saving…",
  saved: "Saved",
  failed: "Not saved",
};

type Shared = {
  detail: TaskDetail;
  actions: TaskSheetActions;
  /** Called once the task is deleted or converted, so the caller can close or leave. */
  onGone: () => void;
  onChanged: () => void;
};

/** Offered for a top-level task in a project that is not archived (ADR-034). */
function ConvertAction({ detail, actions, onGone }: Omit<Shared, "onChanged">) {
  const toast = useToast();
  const [isConfirming, setConfirming] = useState(false);
  const { task } = detail;
  const { title, dueDate, projectName, parentId, status } = task;
  if (projectName === null || parentId !== null || status === "archived") return null;
  const due = dueDate === null ? "" : ` due ${dueDate}`;
  return (
    <>
      <Button
        size="sm"
        onClick={() => {
          setConfirming(true);
        }}
      >
        Convert to project milestone
      </Button>
      <ConfirmDialog
        open={isConfirming}
        onClose={() => {
          setConfirming(false);
        }}
        title={`Make this a milestone of ${projectName}?`}
        description={`Adds the milestone "${title}"${due} to the project and archives this task with its history.`}
        confirmLabel="Convert to milestone"
        destructive={false}
        onConfirm={() => {
          setConfirming(false);
          void actions.convert().then((isConverted) => {
            if (isConverted) {
              toast({ tone: "success", title: `Added as a milestone of ${projectName}` });
              onGone();
            }
          });
        }}
      />
    </>
  );
}

function DeleteAction({ detail, actions, onGone }: Omit<Shared, "onChanged">) {
  const toast = useToast();
  const [isConfirming, setConfirming] = useState(false);
  const { subtasks } = detail;
  return (
    <>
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
              onGone();
            }
          });
        }}
      />
    </>
  );
}

function DetailActions(props: Shared) {
  const { detail, actions, onGone, onChanged } = props;
  const toast = useToast();
  const { task } = detail;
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
      <ConvertAction detail={detail} actions={actions} onGone={onGone} />
      {task.status === "archived" ? null : (
        <Button size="sm" onClick={() => void actions.edit({ status: "archived" })}>
          Archive
        </Button>
      )}
      <DeleteAction detail={detail} actions={actions} onGone={onGone} />
    </div>
  );
}

export function TaskDetailBody(
  props: Shared & {
    projects: readonly ProjectItem[];
    /** Shown in the sheet only: the same task on its own page. */
    fullPageHref?: string;
  },
) {
  const { detail, projects, actions, onGone, onChanged, fullPageHref } = props;
  const { task, subtasks, comments, events } = detail;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex min-h-5 items-center justify-between gap-2">
        <p aria-live="polite" className="text-sm text-muted">
          {SAVE_TEXT[actions.saveState]}
        </p>
        {fullPageHref === undefined ? null : (
          <Link
            href={fullPageHref}
            aria-label="Open in full page"
            title="Open in full page"
            className="inline-flex size-8 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-text [@media(pointer:coarse)]:size-[44px]"
          >
            <Icon name="expand" />
          </Link>
        )}
      </div>
      <TaskFields task={task} projects={projects} actions={actions} />
      {task.parentId === null ? <SubtaskList subtasks={subtasks} actions={actions} /> : null}
      <DependencyList detail={detail} actions={actions} />
      <CommentList comments={comments} actions={actions} />
      <EventHistory events={events} />
      <DetailActions detail={detail} actions={actions} onGone={onGone} onChanged={onChanged} />
    </div>
  );
}
