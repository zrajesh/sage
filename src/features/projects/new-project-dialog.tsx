"use client";
/**
 * New project dialog (design 04, section 7; PRJ-1): name, description, objective, priority, start
 * and target dates.
 * The dates are checked here as well as on the server so the owner sees the reason at once.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select, Textarea, TextInput } from "@/components/ui/field";
import { PROJECT_PRIORITY_VALUES, type CreateProjectBody } from "@/contracts/projects";
import { createProject } from "./api";

type Priority = CreateProjectBody["priority"];

export const PRIORITY_OPTIONS: readonly { value: Priority; label: string }[] =
  PROJECT_PRIORITY_VALUES.map((value) => ({
    value,
    label: `${value.charAt(0).toUpperCase()}${value.slice(1)} priority`,
  }));

export type Draft = {
  name: string;
  description: string;
  objective: string;
  priority: Priority;
  start: string;
  target: string;
};
export type Problems = { name?: string; dates?: string };
const EMPTY: Draft = {
  name: "",
  description: "",
  objective: "",
  priority: "medium",
  start: "",
  target: "",
};

export function problemsOf(draft: Draft): Problems {
  const { name, start, target } = draft;
  return {
    ...(name.trim() === "" ? { name: "Give the project a name." } : {}),
    ...(start !== "" && target !== "" && start > target
      ? { dates: "The start date must be on or before the target date." }
      : {}),
  };
}

/** Field's `error` is optional, so it is passed only when there is one. */
const errorOf = (message: string | undefined) => (message === undefined ? {} : { error: message });

type FieldsProps = { draft: Draft; problems: Problems; onChange: (d: Draft) => void };

/** The words of a project: name, description and objective. */
function TextFields(props: FieldsProps) {
  const { draft, problems, onChange } = props;
  const { name, description, objective } = draft;
  const { name: nameProblem } = problems;
  const set = (change: Partial<Draft>) => {
    onChange({ ...draft, ...change });
  };
  return (
    <>
      <Field id="project-name" label="Name" {...errorOf(nameProblem)}>
        <TextInput
          id="project-name"
          maxLength={120}
          invalid={nameProblem !== undefined}
          value={name}
          onChange={(event) => {
            set({ name: event.target.value });
          }}
        />
      </Field>
      <Field
        id="project-description"
        label="Description"
        optional
        help="What the project is about."
      >
        <Textarea
          id="project-description"
          rows={3}
          maxLength={4000}
          value={description}
          onChange={(event) => {
            set({ description: event.target.value });
          }}
        />
      </Field>
      <Field id="project-objective" label="Objective" optional help="What done looks like.">
        <Textarea
          id="project-objective"
          rows={2}
          maxLength={1000}
          value={objective}
          onChange={(event) => {
            set({ objective: event.target.value });
          }}
        />
      </Field>
    </>
  );
}

export function ProjectFields(props: FieldsProps) {
  const { draft, problems, onChange } = props;
  const { priority, start, target } = draft;
  const { dates: datesProblem } = problems;
  const set = (change: Partial<Draft>) => {
    onChange({ ...draft, ...change });
  };
  return (
    <>
      <TextFields draft={draft} problems={problems} onChange={onChange} />
      <Field id="project-priority" label="Priority">
        <Select
          id="project-priority"
          className="w-full"
          value={priority}
          options={PRIORITY_OPTIONS}
          onChange={(chosen) => {
            set({ priority: chosen });
          }}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="project-start" label="Start date" optional>
          <TextInput
            id="project-start"
            type="date"
            value={start}
            onChange={(event) => {
              set({ start: event.target.value });
            }}
          />
        </Field>
        <Field id="project-target" label="Target date" optional {...errorOf(datesProblem)}>
          <TextInput
            id="project-target"
            type="date"
            invalid={datesProblem !== undefined}
            value={target}
            onChange={(event) => {
              set({ target: event.target.value });
            }}
          />
        </Field>
      </div>
    </>
  );
}

function useNewProject(onClose: () => void, onCreated: (id: string) => void) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [isShowingProblems, setShowingProblems] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const close = () => {
    setDraft(EMPTY);
    setShowingProblems(false);
    setFailure(undefined);
    onClose();
  };
  const submit = async () => {
    setShowingProblems(true);
    if (Object.keys(problemsOf(draft)).length > 0) return;
    const { name, description, objective, priority, start, target } = draft;
    setSaving(true);
    const result = await createProject({
      name: name.trim(),
      description: description.trim(),
      objective: objective.trim(),
      priority,
      startDate: start === "" ? null : start,
      targetDate: target === "" ? null : target,
    });
    setSaving(false);
    if (result.kind === "failed") {
      const { message } = result;
      setFailure(message);
      return;
    }
    const { id } = result;
    close();
    onCreated(id);
  };
  const problems = isShowingProblems ? problemsOf(draft) : {};
  return { draft, setDraft, problems, isSaving, failure, close, submit };
}

export function NewProjectDialog(props: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { open, onClose, onCreated } = props;
  const { draft, setDraft, problems, isSaving, failure, close, submit } = useNewProject(
    onClose,
    onCreated,
  );
  return (
    <Dialog
      open={open}
      onClose={close}
      isDismissible={!isSaving}
      title="New project"
      footer={
        <>
          <Button variant="secondary" disabled={isSaving} onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="new-project-form" loading={isSaving}>
            Create project
          </Button>
        </>
      }
    >
      <form
        id="new-project-form"
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <ProjectFields draft={draft} problems={problems} onChange={setDraft} />
        {failure === undefined ? null : (
          <p role="alert" className="text-sm text-danger-soft-fg">
            {failure}
          </p>
        )}
      </form>
    </Dialog>
  );
}
