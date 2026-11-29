"use client";
/** Onboarding steps 1 to 4 (design 04, section 2): one question per step. */
import {
  ANSWER_LENGTHS,
  MAX_NOTE_FILES,
  MAX_PROJECTS,
  PROJECT_STATUSES,
  TONES,
  type OnboardingAnswers,
} from "@/contracts/onboarding";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/controls";
import { Field, TextInput } from "@/components/ui/field";

export type StepProps = {
  answers: OnboardingAnswers;
  onChange: (next: OnboardingAnswers) => void;
};

export function AboutStep({ answers, onChange }: StepProps) {
  const { name, role, timeZone, workStart, workEnd } = answers;
  return (
    <div className="flex flex-col gap-4">
      <Field id="ob-name" label="Your name">
        <TextInput
          id="ob-name"
          autoComplete="name"
          maxLength={120}
          value={name}
          onChange={(event) => {
            onChange({ ...answers, name: event.target.value });
          }}
        />
      </Field>
      <Field id="ob-role" label="What you do" optional>
        <TextInput
          id="ob-role"
          maxLength={120}
          value={role}
          onChange={(event) => {
            onChange({ ...answers, role: event.target.value });
          }}
        />
      </Field>
      <Field id="ob-zone" label="Time zone" help="Detected from this device.">
        <TextInput
          id="ob-zone"
          maxLength={120}
          value={timeZone}
          onChange={(event) => {
            onChange({ ...answers, timeZone: event.target.value });
          }}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="ob-start" label="Work starts">
          <TextInput
            id="ob-start"
            type="time"
            value={workStart}
            onChange={(event) => {
              onChange({ ...answers, workStart: event.target.value });
            }}
          />
        </Field>
        <Field id="ob-end" label="Work ends">
          <TextInput
            id="ob-end"
            type="time"
            value={workEnd}
            onChange={(event) => {
              onChange({ ...answers, workEnd: event.target.value });
            }}
          />
        </Field>
      </div>
    </div>
  );
}

const LENGTH_OPTIONS = ANSWER_LENGTHS.map((value) => ({
  value,
  label: value.charAt(0).toUpperCase() + value.slice(1),
}));

export function StyleStep({ answers, onChange }: StepProps) {
  const { answerLength, tones } = answers;
  return (
    <div className="flex flex-col gap-6">
      <SegmentedControl
        label="Answer length"
        options={LENGTH_OPTIONS}
        value={answerLength}
        onChange={(next) => {
          onChange({ ...answers, answerLength: next });
        }}
      />
      <div role="group" aria-label="Tone" className="flex flex-wrap gap-2">
        {TONES.map((tone) => {
          const selected = tones.includes(tone);
          return (
            <button
              key={tone}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                onChange({
                  ...answers,
                  tones: selected ? tones.filter((item) => item !== tone) : [...tones, tone],
                });
              }}
              className={`min-h-[44px] rounded-full border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-8 ${
                selected
                  ? "border-accent bg-accent-soft text-accent-soft-fg"
                  : "border-border-strong text-text hover:bg-surface-2"
              }`}
            >
              {tone}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const STATUS_OPTIONS = PROJECT_STATUSES.map((value) => ({ value, label: value }));

type Project = OnboardingAnswers["projects"][number];

function ProjectRow(props: {
  index: number;
  project: Project;
  onPatch: (change: Partial<Project>) => void;
  onRemove: () => void;
}) {
  const { index, project, onPatch, onRemove } = props;
  const { name, goal, status } = project;
  return (
    <fieldset className="flex flex-col gap-3 rounded-md border border-border p-3">
      <legend className="px-1 text-sm text-muted">Project {index + 1}</legend>
      <Field id={`ob-project-${index}`} label="Name">
        <TextInput
          id={`ob-project-${index}`}
          maxLength={120}
          value={name}
          onChange={(event) => {
            onPatch({ name: event.target.value });
          }}
        />
      </Field>
      <Field id={`ob-goal-${index}`} label="One-line goal" optional>
        <TextInput
          id={`ob-goal-${index}`}
          maxLength={300}
          value={goal}
          onChange={(event) => {
            onPatch({ goal: event.target.value });
          }}
        />
      </Field>
      <SegmentedControl
        label={`Status of project ${index + 1}`}
        options={STATUS_OPTIONS}
        value={status}
        onChange={(next) => {
          onPatch({ status: next });
        }}
      />
      <Button variant="destructive-ghost" size="sm" className="self-start" onClick={onRemove}>
        Remove project {index + 1}
      </Button>
    </fieldset>
  );
}

export function ProjectsStep({ answers, onChange }: StepProps) {
  const { projects } = answers;
  const update = (index: number, patch: Partial<(typeof projects)[number]>) => {
    onChange({
      ...answers,
      projects: projects.map((project, at) => (at === index ? { ...project, ...patch } : project)),
    });
  };
  return (
    <div className="flex flex-col gap-4">
      {projects.map((project, index) => (
        <ProjectRow
          key={index}
          index={index}
          project={project}
          onPatch={(change) => {
            update(index, change);
          }}
          onRemove={() => {
            onChange({ ...answers, projects: projects.filter((_, at) => at !== index) });
          }}
        />
      ))}
      {projects.length < MAX_PROJECTS ? (
        <Button
          variant="ghost"
          className="self-start"
          onClick={() => {
            onChange({
              ...answers,
              projects: [...projects, { name: "", goal: "", status: "Active" }],
            });
          }}
        >
          Add project
        </Button>
      ) : null}
    </div>
  );
}

export type NoteFile = {
  id: string;
  name: string;
  state: "reading" | "done" | "failed";
  count: number;
};

export function NotesStep(props: { files: NoteFile[]; onPick: (files: File[]) => void }) {
  const { files, onPick } = props;
  return (
    <div className="flex flex-col gap-4">
      <Field
        id="ob-notes"
        label="Notes to import"
        help={`Markdown, text or PDF, up to ${MAX_NOTE_FILES} files and 2 MB each. Nothing is saved until you confirm it.`}
      >
        <input
          id="ob-notes"
          aria-label="Notes to import"
          type="file"
          multiple
          accept=".md,.markdown,.txt,.pdf"
          onChange={(event) => {
            onPick(Array.from(event.target.files ?? []).slice(0, MAX_NOTE_FILES));
            event.target.value = "";
          }}
          className="block w-full rounded-md border border-dashed border-border-strong bg-surface p-4 text-sm"
        />
      </Field>
      <ul className="flex flex-col gap-2" aria-label="Imported files">
        {files.map(({ id, name, state, count }) => (
          <li key={id} className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate">{name}</span>
            {state === "reading" ? <Badge tone="info">Reading…</Badge> : null}
            {state === "failed" ? <Badge tone="danger">Could not read</Badge> : null}
            {state === "done" ? (
              <Badge tone="success">{count === 1 ? "1 suggestion" : `${count} suggestions`}</Badge>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
