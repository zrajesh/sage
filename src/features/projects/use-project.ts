"use client";
/**
 * Project detail state. Responsibility: load one project and run its writes, reloading after each
 * and telling the owner in a toast when one fails. Public: useProject, type ProjectActions.
 */
import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/toast";
import type {
  DecisionBody,
  ProjectDetail,
  MilestoneBody,
  RiskBody,
  UpdateMilestoneBody,
  UpdateProjectBody,
  UpdateRiskBody,
} from "@/contracts/projects";
import { loadedValue, useInitialLoad } from "@/features/shell/use-load";
import {
  addItem,
  changeItem,
  deleteProject,
  fetchProject,
  updateProject,
  type WriteResult,
} from "./api";

type Target = { kind: "milestones" | "risks"; itemId: string };
type AddInput = ["milestones", MilestoneBody] | ["decisions", DecisionBody] | ["risks", RiskBody];

export type ProjectActions = {
  isBusy: boolean;
  add: (...input: AddInput) => Promise<boolean>;
  change: (target: Target, body: UpdateMilestoneBody | UpdateRiskBody) => Promise<boolean>;
  remove: (target: Target) => Promise<boolean>;
  edit: (body: Omit<UpdateProjectBody, "version">) => Promise<boolean>;
  destroy: () => Promise<boolean>;
};

/** `initial` is the project the page loaded on the server, when that read worked (ADR-146). */
export function useProject(projectId: string, initial?: ProjectDetail) {
  const toast = useToast();
  const load = useCallback(() => fetchProject(projectId), [projectId]);
  const { view, reload } = useInitialLoad(load, initial);
  const [isBusy, setBusy] = useState(false);
  const version = loadedValue(view)?.project.version ?? 0;
  const run = async (work: () => Promise<WriteResult>, shouldReload = true): Promise<boolean> => {
    setBusy(true);
    const result = await work();
    setBusy(false);
    if (result.kind === "failed") {
      const { message } = result;
      toast({ tone: "danger", title: message });
    }
    if (shouldReload || result.kind === "failed") await reload();
    return result.kind === "saved";
  };
  const actions: ProjectActions = {
    isBusy,
    add: async (kind, body) => await run(() => addItem(projectId, kind, body)),
    change: async (target, body) =>
      await run(() => changeItem({ projectId, ...target }, { method: "PATCH", body })),
    remove: async (target) =>
      await run(() => changeItem({ projectId, ...target }, { method: "DELETE" })),
    edit: async (body) => await run(() => updateProject(projectId, { ...body, version })),
    destroy: async () => await run(() => deleteProject(projectId), false),
  };
  return { view, reload, actions };
}
