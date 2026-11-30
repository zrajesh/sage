"use client";
/** Every project, for the project pickers on task screens; empty until loaded or if it failed. */
import { useCallback } from "react";
import type { ProjectItem } from "@/contracts/projects";
import { fetchProjects } from "@/features/projects/api";
import { loadedValue, useLoad } from "@/features/shell/use-load";

const NO_PROJECTS: readonly ProjectItem[] = [];

export function useProjectOptions(): readonly ProjectItem[] {
  const load = useCallback(() => fetchProjects("all"), []);
  const { view } = useLoad(load);
  return loadedValue(view) ?? NO_PROJECTS;
}
