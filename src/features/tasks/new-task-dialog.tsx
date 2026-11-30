"use client";
/**
 * New task dialog (design 04, section 6; TSK-1): title, project, priority and an optional due date.
 * Nothing is filled in by guess; the view the owner is on only sets where the task starts.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select, TextInput } from "@/components/ui/field";
import type { ProjectItem } from "@/contracts/projects";
import type { CreateTaskBody, TaskItem } from "@/contracts/tasks";

const PRIORITIES: { value: TaskItem["priority"]; label: string }[] = [
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const withNoProject = (projects: readonly ProjectItem[]) => [
  { value: "", label: "No project" },
  ...projects.map(({ id, name }) => ({ value: id, label: name })),
];

function TitleField(props: {
  title: string;
  error: string | undefined;
  onChange: (title: string) => void;
}) {
  const { title, error, onChange } = props;
  return (
    <Field id="new-task-title" label="Title" {...(error === undefined ? {} : { error })}>
      <TextInput
        id="new-task-title"
        maxLength={300}
        invalid={error !== undefined}
        aria-describedby={error === undefined ? undefined : "new-task-title-message"}
        value={title}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </Field>
  );
}

function NewTaskForm(props: {
  projects: readonly ProjectItem[];
  defaults: Partial<CreateTaskBody>;
  onCancel: () => void;
  onCreate: (body: Partial<CreateTaskBody>) => Promise<string | undefined>;
}) {
  const { projects, defaults, onCancel, onCreate } = props;
  const { title: defaultTitle, projectId: defaultProject, dueDate: defaultDue } = defaults;
  const [title, setTitle] = useState(defaultTitle ?? "");
  const [projectId, setProjectId] = useState(defaultProject ?? "");
  const [priority, setPriority] = useState<TaskItem["priority"]>("medium");
  const [dueDate, setDueDate] = useState(defaultDue ?? "");
  const [error, setError] = useState<string | undefined>(undefined);
  const [isSaving, setSaving] = useState(false);
  const projectOptions = withNoProject(projects);
  return (
    <form
      className="flex flex-col gap-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = title.trim();
        if (trimmed === "") {
          setError("Give the task a title.");
          return;
        }
        setSaving(true);
        const body = { ...defaults, title: trimmed, priority, projectId: projectId || null };
        void onCreate({ ...body, dueDate: dueDate === "" ? null : dueDate }).then(() => {
          setSaving(false);
        });
      }}
    >
      <TitleField
        title={title}
        error={error}
        onChange={(next) => {
          setTitle(next);
          setError(undefined);
        }}
      />
      <Field id="new-task-project" label="Project">
        <Select
          id="new-task-project"
          className="w-full"
          value={projectId}
          options={projectOptions}
          onChange={setProjectId}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="new-task-priority" label="Priority">
          <Select
            id="new-task-priority"
            className="w-full"
            value={priority}
            options={PRIORITIES}
            onChange={setPriority}
          />
        </Field>
        <Field id="new-task-due" label="Due date" optional>
          <TextInput
            id="new-task-due"
            type="date"
            value={dueDate}
            onChange={(event) => {
              setDueDate(event.target.value);
            }}
          />
        </Field>
      </div>
      <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" type="submit" loading={isSaving}>
          Create task
        </Button>
      </div>
    </form>
  );
}

export function NewTaskDialog(props: {
  open: boolean;
  projects: readonly ProjectItem[];
  defaults: Partial<CreateTaskBody>;
  onClose: () => void;
  onCreate: (body: Partial<CreateTaskBody>) => Promise<string | undefined>;
}) {
  const { open, projects, defaults, onClose, onCreate } = props;
  return (
    <Dialog open={open} onClose={onClose} title="New task">
      {open ? (
        <NewTaskForm
          projects={projects}
          defaults={defaults}
          onCancel={onClose}
          onCreate={async (body) => {
            const id = await onCreate(body);
            if (id !== undefined) onClose();
            return id;
          }}
        />
      ) : null}
    </Dialog>
  );
}
