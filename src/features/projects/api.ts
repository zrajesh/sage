/** Project API calls from the browser, with validated responses. */
import * as z from "zod/mini";
import {
  projectDetailSchema,
  projectListSchema,
  projectOverviewListSchema,
  statusReportSchema,
  type CreateProjectBody,
  type DecisionBody,
  type MilestoneBody,
  type ProjectDetail,
  type RiskBody,
  type StatusReport,
  type UpdateMilestoneBody,
  type UpdateProjectBody,
  type UpdateRiskBody,
  type ProjectItem,
  type ProjectOverviewList,
  type PROJECT_STATUS_VALUES,
} from "@/contracts/projects";
import {
  collectionSchema,
  ingestResultSchema,
  projectDocumentsSchema,
  type Collection,
  type ProjectDocuments,
} from "@/contracts/knowledge";
import { memoryListSchema, type MemoryDetail } from "@/contracts/memory";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

export type StatusFilter = (typeof PROJECT_STATUS_VALUES)[number] | "all";

/** The project list as the screen uses it; also validates the page's server-loaded first answer. */
export const projectItems = z.pipe(
  projectListSchema,
  z.transform(({ items }: z.output<typeof projectListSchema>) => items),
);

export async function fetchProjects(status: StatusFilter): Promise<LoadResult<ProjectItem[]>> {
  const query = status === "all" ? "" : `?status=${status}`;
  return await loadJson(`/api/v1/projects${query}`, projectItems);
}

export async function fetchProject(id: string): Promise<LoadResult<ProjectDetail>> {
  return await loadJson(`/api/v1/projects/${encodeURIComponent(id)}`, projectDetailSchema);
}

/** The outcome of a write: the new record's ID, or a plain reason it failed. */
export type WriteResult = { kind: "saved"; id: string } | { kind: "failed"; message: string };

const FAILED: WriteResult = { kind: "failed", message: "Sage could not be reached. Try again." };

async function writeResult(response: Response | undefined, fallbackId = ""): Promise<WriteResult> {
  if (response === undefined) return FAILED;
  const { ok, status } = response;
  const body: unknown = await response.json().catch(() => undefined);
  if (ok) {
    const id = typeof body === "object" && body !== null && "id" in body ? body.id : fallbackId;
    return { kind: "saved", id: typeof id === "string" ? id : fallbackId };
  }
  if (status === 409) {
    return { kind: "failed", message: "This changed somewhere else. Reload to see the latest." };
  }
  return { kind: "failed", message: "Could not save. Check the fields and try again." };
}

/** POST with a fresh Idempotency-Key, so a retried request cannot create a second record. */
export async function postCreate(url: string, body: unknown): Promise<WriteResult> {
  const response = await apiFetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
    body: JSON.stringify(body),
  }).catch(() => undefined);
  return await writeResult(response);
}

export async function sendChange(
  url: string,
  init: { method: "PATCH" | "DELETE"; body?: unknown },
): Promise<WriteResult> {
  const { method, body } = init;
  const response = await apiFetch(url, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => undefined);
  return await writeResult(response);
}

export async function createProject(body: CreateProjectBody): Promise<WriteResult> {
  return await postCreate("/api/v1/projects", body);
}

const projectUrl = (id: string) => `/api/v1/projects/${encodeURIComponent(id)}`;

export async function updateProject(
  id: string,
  body: Omit<UpdateProjectBody, "version"> & { version: number },
): Promise<WriteResult> {
  return await sendChange(projectUrl(id), { method: "PATCH", body });
}

export async function deleteProject(id: string): Promise<WriteResult> {
  return await sendChange(projectUrl(id), { method: "DELETE" });
}

/** Adds a milestone, decision or risk to the project. */
export async function addItem(
  projectId: string,
  kind: "milestones" | "decisions" | "risks",
  body: MilestoneBody | DecisionBody | RiskBody,
): Promise<WriteResult> {
  return await postCreate(`${projectUrl(projectId)}/${kind}`, body);
}

/** Changes or deletes one milestone or risk. */
export async function changeItem(
  target: { projectId: string; kind: "milestones" | "risks"; itemId: string },
  change: { method: "PATCH"; body: UpdateMilestoneBody | UpdateRiskBody } | { method: "DELETE" },
): Promise<WriteResult> {
  const { projectId, kind, itemId } = target;
  return await sendChange(`${projectUrl(projectId)}/${kind}/${encodeURIComponent(itemId)}`, change);
}

export async function fetchStatusReport(id: string): Promise<LoadResult<StatusReport>> {
  return await loadJson(`${projectUrl(id)}/report`, statusReportSchema);
}

const memoryItems = z.pipe(
  memoryListSchema,
  z.transform(({ items }: z.output<typeof memoryListSchema>) => items),
);

/** Memories linked to the project (design 04, section 8, Memory tab). */
export async function fetchProjectMemories(id: string): Promise<LoadResult<MemoryDetail[]>> {
  return await loadJson(`/api/v1/memories?project=${encodeURIComponent(id)}`, memoryItems);
}

/** The project's collection and its documents (design 04, section 8, Documents tab). */
export async function fetchProjectDocuments(id: string): Promise<LoadResult<ProjectDocuments>> {
  return await loadJson(`${projectUrl(id)}/documents`, projectDocumentsSchema);
}

/** Finds or makes the project's collection; `message` says why not when it is undefined. */
export async function ensureProjectCollection(
  id: string,
): Promise<{ collection: Collection | undefined; message: string }> {
  const response = await apiFetch(`${projectUrl(id)}/collection`, { method: "POST" }).catch(
    () => undefined,
  );
  if (response === undefined) {
    return { collection: undefined, message: "Sage could not be reached. Try again." };
  }
  const body: unknown = await response.json().catch(() => undefined);
  const { success, data } = collectionSchema.safeParse(body);
  if (response.ok && success) return { collection: data, message: "" };
  return { collection: undefined, message: errorMessage(body) };
}

/** What happened when the status report was saved, in words for a toast. */
export type SaveReportResult =
  { kind: "saved"; isNew: boolean } | { kind: "failed"; message: string };

export async function saveReportToDocuments(id: string): Promise<SaveReportResult> {
  const response = await apiFetch(`${projectUrl(id)}/report/document`, { method: "POST" }).catch(
    () => undefined,
  );
  if (response === undefined) {
    return { kind: "failed", message: "Sage could not be reached. Try again." };
  }
  const body: unknown = await response.json().catch(() => undefined);
  const { success, data } = ingestResultSchema.safeParse(body);
  if (!response.ok || !success) return { kind: "failed", message: errorMessage(body) };
  const { outcome, document } = data;
  if (document.status !== "ready") {
    return { kind: "failed", message: document.statusReason ?? "It could not be indexed." };
  }
  return { kind: "saved", isNew: outcome !== "duplicate" };
}

function errorMessage(body: unknown): string {
  if (typeof body === "object" && body !== null && "error" in body) {
    const { error } = body;
    if (typeof error === "object" && error !== null && "message" in error) {
      const { message } = error;
      if (typeof message === "string") return message;
    }
  }
  return "Something went wrong. Try again.";
}

/** Active projects with health and next action, for Home (HOME-1). */
export async function fetchProjectOverview(): Promise<LoadResult<ProjectOverviewList>> {
  return await loadJson("/api/v1/projects/overview", projectOverviewListSchema);
}
