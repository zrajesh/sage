"use client";
/**
 * Milestones tab (design 04, section 8): milestones in due-date order with progress; each can be
 * completed, reopened or deleted, and new ones are added inline.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/controls";
import { Field, TextInput } from "@/components/ui/field";
import { ProgressBar } from "@/components/ui/progress";
import type { ProjectDetail } from "@/contracts/projects";
import { useDayFormat } from "./use-day-format";
import { NoneYet, TabSection } from "./item-list";
import type { ProjectActions } from "./use-project";

type Milestone = ProjectDetail["milestones"][number];

function MilestoneForm(props: { actions: ProjectActions; onDone: () => void }) {
  const { actions, onDone } = props;
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  return (
    <form
      className="flex flex-col gap-3 rounded-md border border-border p-4 sm:flex-row sm:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        if (title.trim() === "") return;
        void actions
          .add("milestones", { title: title.trim(), dueDate: dueDate === "" ? null : dueDate })
          .then((isSaved) => {
            if (isSaved) onDone();
          });
      }}
    >
      <div className="flex-1">
        <Field id="milestone-title" label="Milestone">
          <TextInput
            id="milestone-title"
            required
            maxLength={200}
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
          />
        </Field>
      </div>
      <Field id="milestone-due" label="Due date" optional>
        <TextInput
          id="milestone-due"
          type="date"
          value={dueDate}
          onChange={(event) => {
            setDueDate(event.target.value);
          }}
        />
      </Field>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" loading={actions.isBusy}>
          Add
        </Button>
      </div>
    </form>
  );
}

function MilestoneRow(props: { milestone: Milestone; actions: ProjectActions }) {
  const { milestone, actions } = props;
  const { id, title, dueDate, completedAt } = milestone;
  const formatDay = useDayFormat();
  // Ticks at once; the reload after the write confirms it, or puts it back if the write failed.
  const [shown, setShown] = useState<boolean | undefined>(undefined);
  const isDone = shown ?? completedAt !== null;
  return (
    <li className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-b-0">
      <div className="min-w-0 flex-1">
        <Checkbox
          id={`milestone-${id}`}
          label={title}
          checked={isDone}
          onChange={(isCompleted) => {
            setShown(isCompleted);
            void actions.change({ kind: "milestones", itemId: id }, { isCompleted }).then(() => {
              setShown(undefined);
            });
          }}
        />
      </div>
      <span className="text-sm text-muted">
        {dueDate === null ? "No due date" : `Due ${formatDay(dueDate)}`}
      </span>
      <Button
        size="sm"
        variant="destructive-ghost"
        aria-label={`Delete milestone: ${title}`}
        onClick={() => {
          void actions.remove({ kind: "milestones", itemId: id });
        }}
      >
        Delete
      </Button>
    </li>
  );
}

export function MilestonesTab(props: {
  milestones: readonly Milestone[];
  actions: ProjectActions;
}) {
  const { milestones, actions } = props;
  const [isAdding, setAdding] = useState(false);
  const done = milestones.filter(({ completedAt }) => completedAt !== null).length;
  return (
    <TabSection
      title="Milestones"
      action={
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setAdding(true);
          }}
        >
          Add milestone
        </Button>
      }
    >
      {isAdding ? (
        <MilestoneForm
          actions={actions}
          onDone={() => {
            setAdding(false);
          }}
        />
      ) : null}
      {milestones.length === 0 ? (
        <NoneYet>No milestones yet. Add the first checkpoint on the way to the objective.</NoneYet>
      ) : (
        <>
          <ProgressBar value={done} max={milestones.length} label="Milestones completed" />
          <p className="text-sm text-muted">
            {done} of {milestones.length} completed
          </p>
          <ul aria-label="Milestones">
            {milestones.map((milestone) => (
              <MilestoneRow key={milestone.id} milestone={milestone} actions={actions} />
            ))}
          </ul>
        </>
      )}
    </TabSection>
  );
}
