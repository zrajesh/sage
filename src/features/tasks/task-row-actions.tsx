"use client";
/**
 * Row actions for a task (design 02 list row "More", design 06 section 4): a bottom action sheet
 * with large rows (Open task, Complete or Mark as not done, Delete task), reached by the row's More
 * button on touch screens, a swipe left or a long press. Delete asks first. Public: TaskActionSheet.
 */
import { useState } from "react";
import { ConfirmDialog, Sheet } from "@/components/ui/dialog";
import type { TaskItem } from "@/contracts/tasks";

const ROW =
  "flex min-h-[48px] w-full items-center rounded-md px-3 text-left text-base hover:bg-surface-2 " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function TaskActionSheet(props: {
  task: TaskItem | undefined;
  onClose: () => void;
  onOpen: (id: string) => void;
  onComplete: (task: TaskItem, isCompleted: boolean) => Promise<boolean>;
  onRemove: (task: TaskItem) => Promise<boolean>;
}) {
  const { task, onClose, onOpen, onComplete, onRemove } = props;
  const [isConfirming, setConfirming] = useState(false);
  const { status, title } = task ?? { status: undefined, title: "Task" };
  const isDone = status === "completed";
  const run = (action: (chosen: TaskItem) => void) => () => {
    if (task === undefined) return;
    onClose();
    action(task);
  };
  return (
    <>
      <Sheet open={task !== undefined} onClose={onClose} title={title}>
        <div className="-mx-2 flex flex-col">
          <button
            type="button"
            className={ROW}
            onClick={run(({ id }) => {
              onOpen(id);
            })}
          >
            Open task
          </button>
          <button
            type="button"
            className={ROW}
            onClick={run((chosen) => void onComplete(chosen, !isDone))}
          >
            {isDone ? "Mark as not done" : "Complete"}
          </button>
          <button
            type="button"
            className={`${ROW} text-danger`}
            onClick={() => {
              setConfirming(true);
            }}
          >
            Delete task
          </button>
        </div>
      </Sheet>
      <ConfirmDialog
        open={isConfirming && task !== undefined}
        onClose={() => {
          setConfirming(false);
        }}
        title="Delete this task?"
        description="Its subtasks, comments and history are deleted too. This cannot be undone."
        confirmLabel="Delete task"
        onConfirm={run((chosen) => {
          setConfirming(false);
          void onRemove(chosen);
        })}
      />
    </>
  );
}
