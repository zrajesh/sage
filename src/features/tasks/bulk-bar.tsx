"use client";
/**
 * Bulk bar (design 02 bulk selection, design 04 section 6): slides up while tasks are selected and
 * shows "3 selected" with Set status, Set due date, Move to project and Delete. Delete asks first;
 * the other changes apply at once and offer Undo in a toast (handled by the caller).
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field, Select, TextInput } from "@/components/ui/field";
import { TASK_STATUS_VALUES, type BulkTaskChange, type TaskItem } from "@/contracts/tasks";
import type { ProjectItem } from "@/contracts/projects";
import { STATUS_LABELS } from "./task-fields";

const NO_PROJECT = "none";
const STATUS_CHOICES: { value: TaskItem["status"] | ""; label: string }[] = [
  { value: "", label: "Set status" },
  ...TASK_STATUS_VALUES.map((value) => ({ value, label: STATUS_LABELS[value] })),
];

function DueDateDialog(props: {
  open: boolean;
  count: number;
  onClose: () => void;
  onApply: (dueDate: string | null) => void;
}) {
  const { open, count, onClose, onApply } = props;
  const [dueDate, setDueDate] = useState("");
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Set due date"
      description={`For ${count === 1 ? "1 selected task" : `${count} selected tasks`}.`}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              onApply(null);
            }}
          >
            Clear due date
          </Button>
          <Button
            variant="primary"
            disabled={dueDate === ""}
            onClick={() => {
              onApply(dueDate);
            }}
          >
            Set date
          </Button>
        </>
      }
    >
      <Field id="bulk-due-date" label="Due date">
        <TextInput
          id="bulk-due-date"
          type="date"
          value={dueDate}
          onChange={(event) => {
            setDueDate(event.target.value);
          }}
        />
      </Field>
    </Dialog>
  );
}

type Overlay = "none" | "due" | "delete";

function BulkActions(props: {
  projects: readonly ProjectItem[];
  isOff: boolean;
  onApply: (change: BulkTaskChange) => void;
  onAsk: (overlay: Overlay) => void;
}) {
  const { projects, isOff, onApply, onAsk } = props;
  const projectChoices = [
    { value: "", label: "Move to project" },
    { value: NO_PROJECT, label: "No project" },
    ...projects.map(({ id, name }) => ({ value: id, label: name })),
  ];
  return (
    <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
      <Select
        id="bulk-status"
        aria-label="Set status"
        value=""
        disabled={isOff}
        options={STATUS_CHOICES}
        onChange={(status) => {
          if (status !== "") onApply({ kind: "status", status });
        }}
      />
      <Button
        size="sm"
        className="justify-center"
        disabled={isOff}
        onClick={() => {
          onAsk("due");
        }}
      >
        Set due date
      </Button>
      <Select
        id="bulk-project"
        aria-label="Move to project"
        className="sm:max-w-[200px]"
        value=""
        disabled={isOff}
        options={projectChoices}
        onChange={(projectId) => {
          if (projectId === "") return;
          onApply({ kind: "project", projectId: projectId === NO_PROJECT ? null : projectId });
        }}
      />
      <Button
        variant="destructive-ghost"
        size="sm"
        className="justify-center"
        disabled={isOff}
        onClick={() => {
          onAsk("delete");
        }}
      >
        Delete
      </Button>
    </div>
  );
}

export function BulkBar(props: {
  count: number;
  projects: readonly ProjectItem[];
  isBusy: boolean;
  onApply: (change: BulkTaskChange) => void;
  onCancel: () => void;
}) {
  const { count, projects, isBusy, onApply, onCancel } = props;
  const [overlay, setOverlay] = useState<Overlay>("none");
  const close = () => {
    setOverlay("none");
  };
  const isOff = count === 0 || isBusy;
  return (
    <div
      role="region"
      aria-label="Bulk actions"
      className="sticky bottom-[calc(56px+env(safe-area-inset-bottom))] z-10 flex justify-center sm:bottom-6"
    >
      <div className="flex w-full animate-slide-up flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 shadow-3 sm:w-fit sm:max-w-full">
        <span aria-live="polite" className="mr-auto font-mono text-sm sm:mr-2">
          {count} selected
        </span>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <BulkActions projects={projects} isOff={isOff} onApply={onApply} onAsk={setOverlay} />
      </div>
      <DueDateDialog
        open={overlay === "due"}
        count={count}
        onClose={close}
        onApply={(dueDate) => {
          close();
          onApply({ kind: "due_date", dueDate });
        }}
      />
      <ConfirmDialog
        open={overlay === "delete"}
        onClose={close}
        title={count === 1 ? "Delete 1 task?" : `Delete ${count} tasks?`}
        description="Their subtasks, comments and history are deleted too. This cannot be undone."
        confirmLabel={count === 1 ? "Delete task" : "Delete tasks"}
        onConfirm={() => {
          close();
          onApply({ kind: "delete" });
        }}
      />
    </div>
  );
}
