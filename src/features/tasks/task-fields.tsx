"use client";
/**
 * The task sheet's own fields (design 04, section 6): title edited inline, status, priority, due
 * date, project and a Markdown description. Each saves on its own as soon as it changes (text on
 * leaving the field), so there is no Save button.
 */
import { useState } from "react";
import { Field, Select, Textarea, TextInput } from "@/components/ui/field";
import { TASK_STATUS_VALUES, type TaskItem } from "@/contracts/tasks";
import type { ProjectItem } from "@/contracts/projects";
import type { TaskSheetActions } from "./use-task";

export const STATUS_LABELS: Record<TaskItem["status"], string> = {
  inbox: "Inbox",
  planned: "Planned",
  in_progress: "In progress",
  blocked: "Blocked",
  completed: "Completed",
  cancelled: "Cancelled",
  archived: "Archived",
};
const STATUS_OPTIONS = TASK_STATUS_VALUES.map((value) => ({ value, label: STATUS_LABELS[value] }));
const PRIORITY_OPTIONS: { value: TaskItem["priority"]; label: string }[] = [
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

/**
 * A text field's draft. It follows the saved value while the owner is not editing, so a save from
 * another field never remounts it (which would drop focus) or overwrites text being typed.
 */
function useDraft(saved: string) {
  const [draft, setDraft] = useState(saved);
  const [seen, setSeen] = useState(saved);
  const [isEditing, setEditing] = useState(false);
  if (saved !== seen && !isEditing) {
    setSeen(saved);
    setDraft(saved);
  }
  const focusHandlers = {
    onFocus: () => {
      setEditing(true);
    },
  };
  const stopEditing = () => {
    setEditing(false);
  };
  return { draft, setDraft, focusHandlers, stopEditing };
}

/** A typed date is saved once its year is complete (typing "2026" passes through "0002"). */
function isCompleteDate(value: string): boolean {
  const year = Number(value.slice(0, 4));
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && year >= 1900;
}

function TitleField({ task, actions }: { task: TaskItem; actions: TaskSheetActions }) {
  const { id, title } = task;
  const { draft, setDraft, focusHandlers, stopEditing } = useDraft(title);
  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed === "") {
      setDraft(title);
      return;
    }
    if (trimmed !== title) void actions.edit({ title: trimmed });
  };
  return (
    <TextInput
      id={`task-title-${id}`}
      aria-label="Title"
      maxLength={300}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      {...focusHandlers}
      onBlur={() => {
        stopEditing();
        commit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
      }}
      className="text-lg font-semibold"
    />
  );
}

function DescriptionField({ task, actions }: { task: TaskItem; actions: TaskSheetActions }) {
  const { id, description } = task;
  const { draft, setDraft, focusHandlers, stopEditing } = useDraft(description);
  return (
    <Field id={`task-description-${id}`} label="Description" help="Markdown" optional>
      <Textarea
        id={`task-description-${id}`}
        rows={4}
        maxLength={10000}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        {...focusHandlers}
        onBlur={() => {
          stopEditing();
          if (draft.trim() !== description) void actions.edit({ description: draft });
        }}
      />
    </Field>
  );
}

export function TaskFields(props: {
  task: TaskItem;
  projects: readonly ProjectItem[];
  actions: TaskSheetActions;
}) {
  const { task, projects, actions } = props;
  const { id, status, priority, dueDate, projectId, parentId } = task;
  const projectOptions = [
    { value: "", label: "No project" },
    ...projects.map(({ id: value, name }) => ({ value, label: name })),
  ];
  return (
    <div className="flex flex-col gap-3">
      <TitleField task={task} actions={actions} />
      <div className="grid grid-cols-2 gap-3">
        <Field id={`task-status-${id}`} label="Status">
          <Select
            id={`task-status-${id}`}
            className="w-full"
            value={status}
            options={STATUS_OPTIONS}
            onChange={(next) => void actions.edit({ status: next })}
          />
        </Field>
        <Field id={`task-priority-${id}`} label="Priority">
          <Select
            id={`task-priority-${id}`}
            className="w-full"
            value={priority}
            options={PRIORITY_OPTIONS}
            onChange={(next) => void actions.edit({ priority: next })}
          />
        </Field>
        <Field id={`task-due-${id}`} label="Due date" optional>
          <TextInput
            id={`task-due-${id}`}
            type="date"
            value={dueDate ?? ""}
            onChange={(event) => {
              const { value } = event.target;
              if (value === "") void actions.edit({ dueDate: null });
              else if (isCompleteDate(value)) void actions.edit({ dueDate: value });
            }}
          />
        </Field>
        {parentId === null ? (
          <Field id={`task-project-${id}`} label="Project">
            <Select
              id={`task-project-${id}`}
              className="w-full"
              value={projectId ?? ""}
              options={projectOptions}
              onChange={(next) => void actions.edit({ projectId: next === "" ? null : next })}
            />
          </Field>
        ) : null}
      </div>
      <DescriptionField task={task} actions={actions} />
    </div>
  );
}
