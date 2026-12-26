"use client";
/**
 * Move to project (design 04 sections 4 and 5): puts a chat into one of the owner's projects, or
 * takes it out. Archived projects are left out unless the chat is already in one.
 * Public: MoveToProjectDialog, moveOptions.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/field";
import type { ChatProject } from "@/contracts/chat";
import type { ProjectItem } from "@/contracts/projects";
import { useProjectOptions } from "@/features/tasks/use-project-options";

/** The value of the "No project" option; project ids are UUIDs, so it never clashes. */
export const NO_PROJECT = "none";
const none = { value: NO_PROJECT, label: "No project" };

export function moveOptions(
  projects: readonly Pick<ProjectItem, "id" | "name" | "status">[],
  current: ChatProject | null,
): { value: string; label: string }[] {
  const currentId = current?.id;
  const open = projects.filter(({ id, status }) => status !== "archived" || id === currentId);
  const listed = open.map(({ id, name }) => ({ value: id, label: name }));
  if (current === null) return [none, ...listed];
  const { id, name } = current;
  const isCurrentListed = listed.some(({ value }) => value === id);
  return isCurrentListed ? [none, ...listed] : [none, { value: id, label: name }, ...listed];
}

type Props = {
  current: ChatProject | null;
  onClose: () => void;
  /** Resolves when the move was saved or refused; the dialog stays busy until then. */
  onMove: (project: ChatProject | null) => Promise<void>;
};

/** Rendered only while open, so the projects are read when the owner asks to move the chat. */
export function MoveToProjectDialog({ current, onClose, onMove }: Props) {
  const projects = useProjectOptions();
  const [choice, setChoice] = useState(current?.id ?? NO_PROJECT);
  const [isSaving, setSaving] = useState(false);
  const options = moveOptions(projects, current);
  const chosen = options.find(({ value }) => value === choice);
  const move = async () => {
    setSaving(true);
    const { value, label } = chosen ?? none;
    const project = value === NO_PROJECT ? null : { id: value, name: label };
    await onMove(project);
    setSaving(false);
    onClose();
  };
  const isUnchanged = choice === (current?.id ?? NO_PROJECT);
  return (
    <Dialog
      open
      title="Move to project"
      description="The chat is listed with the project. Its messages stay as they are."
      onClose={onClose}
      isDismissible={!isSaving}
      footer={
        <>
          <Button onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={isSaving}
            disabled={isUnchanged}
            onClick={() => void move()}
          >
            Move chat
          </Button>
        </>
      }
    >
      <Field id="chat-project" label="Project">
        <Select
          id="chat-project"
          className="w-full"
          value={choice}
          options={options}
          onChange={setChoice}
        />
      </Field>
    </Dialog>
  );
}
