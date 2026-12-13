"use client";
/**
 * Edit details dialog (design 04, section 8 header menu): the same fields as a new project,
 * started from the saved values. Only changed fields are sent, with the version that was read, so
 * an edit made elsewhere in the meantime is refused rather than overwritten.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import type { ProjectItem, UpdateProjectBody } from "@/contracts/projects";
import { problemsOf, ProjectFields, type Draft } from "./new-project-dialog";
import type { ProjectActions } from "./use-project";

const draftOf = (project: ProjectItem): Draft => {
  const { name, description, objective, priority, startDate, targetDate } = project;
  return {
    ...{ name, description, objective, priority },
    start: startDate ?? "",
    target: targetDate ?? "",
  };
};

function changesOf(project: ProjectItem, draft: Draft): Omit<UpdateProjectBody, "version"> {
  const { name, description, objective, priority, startDate, targetDate } = project;
  const { name: newName, description: newDescription, objective: newObjective } = draft;
  const { priority: newPriority, start, target } = draft;
  const nextStart = start === "" ? null : start;
  const nextTarget = target === "" ? null : target;
  return {
    ...(newName.trim() === name ? {} : { name: newName.trim() }),
    ...(newDescription.trim() === description ? {} : { description: newDescription.trim() }),
    ...(newObjective.trim() === objective ? {} : { objective: newObjective.trim() }),
    ...(newPriority === priority ? {} : { priority: newPriority }),
    ...(nextStart === startDate ? {} : { startDate: nextStart }),
    ...(nextTarget === targetDate ? {} : { targetDate: nextTarget }),
  };
}

function EditForm(props: { project: ProjectItem; actions: ProjectActions; onDone: () => void }) {
  const { project, actions, onDone } = props;
  const { edit, isBusy } = actions;
  const [draft, setDraft] = useState(() => draftOf(project));
  const [isShowingProblems, setShowingProblems] = useState(false);
  const submit = async () => {
    setShowingProblems(true);
    if (Object.keys(problemsOf(draft)).length > 0) return;
    const changes = changesOf(project, draft);
    if (Object.keys(changes).length === 0 || (await edit(changes))) onDone();
  };
  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <ProjectFields
        draft={draft}
        problems={isShowingProblems ? problemsOf(draft) : {}}
        onChange={setDraft}
      />
      <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" disabled={isBusy} onClick={onDone}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" loading={isBusy}>
          Save changes
        </Button>
      </div>
    </form>
  );
}

export function EditProjectDialog(props: {
  project: ProjectItem;
  actions: ProjectActions;
  open: boolean;
  onClose: () => void;
}) {
  const { project, actions, open, onClose } = props;
  return (
    <Dialog open={open} onClose={onClose} title="Edit details">
      {/* Mounted only while open, so each opening starts from the saved values. */}
      {open ? <EditForm project={project} actions={actions} onDone={onClose} /> : null}
    </Dialog>
  );
}
