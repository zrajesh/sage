"use client";
/**
 * The composer's project picker (design 04 section 5, "Context: project"): a combobox of the
 * owner's open projects (plus the chat's own, even when archived) and "No project", with
 * "Create project 'X'". Loaded on first use, inside the chip's popover. Public: ProjectPicker.
 */
import { useState } from "react";
import { Combobox } from "@/components/ui/combobox";
import { useToast } from "@/components/ui/toast";
import type { ChatProject } from "@/contracts/chat";
import { createProject } from "@/features/projects/api";
import { useProjectOptions } from "@/features/tasks/use-project-options";
import { moveOptions, NO_PROJECT } from "./move-project-dialog";

type Props = {
  current: ChatProject | null;
  /** Saves the chat's new project; resolves once saved or refused. */
  onMove: (project: ChatProject | null) => Promise<void>;
  /** Closes the popover, returning focus to the chip. */
  onDone: () => void;
};

export function ProjectPicker({ current, onMove, onDone }: Props) {
  const projects = useProjectOptions();
  const toast = useToast();
  const [isSaving, setSaving] = useState(false);
  const save = async (project: ChatProject | null) => {
    setSaving(true);
    await onMove(project);
    setSaving(false);
    onDone();
  };
  const create = async (name: string) => {
    setSaving(true);
    const result = await createProject({
      name,
      description: "",
      objective: "",
      priority: "medium",
      startDate: null,
      targetDate: null,
    });
    if (result.kind === "failed") {
      const { message } = result;
      setSaving(false);
      toast({ tone: "danger", title: "Could not create the project", description: message });
      return;
    }
    const { id } = result;
    await save({ id, name });
  };
  return (
    <Combobox
      id="composer-project"
      label="Project"
      placeholder="Search or create a project"
      options={moveOptions(projects, current)}
      value={current?.id ?? NO_PROJECT}
      onSelect={({ value, label }) => {
        if (value === (current?.id ?? NO_PROJECT)) onDone();
        else void save(value === NO_PROJECT ? null : { id: value, name: label });
      }}
      createLabel={(name) => `Create project "${name}"`}
      onCreate={(name) => void create(name)}
      isDisabled={isSaving}
      isInline
      isFocusedOnMount
    />
  );
}
