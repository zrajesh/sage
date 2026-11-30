/** Task API calls from the browser, with validated responses (design 04, section 6). */
import { z } from "zod";
import {
  bulkTaskResultSchema,
  convertTaskResultSchema,
  taskDetailSchema,
  taskListSchema,
  type BulkTaskBody,
  type CreateTaskBody,
  type TaskDetail,
  type TaskListQuery,
  type UpdateTaskBody,
} from "@/contracts/tasks";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

export type TaskList = { items: TaskDetail["task"][]; today: string };

export async function fetchTasks(query: TaskListQuery): Promise<LoadResult<TaskList>> {
  const { view, projectId, priority, search } = query;
  const params = new URLSearchParams({ view });
  if (projectId !== undefined) params.set("projectId", projectId);
  if (priority !== undefined) params.set("priority", priority);
  if (search !== undefined) params.set("search", search);
  return await loadJson(`/api/v1/tasks?${params.toString()}`, taskListSchema);
}

const taskUrl = (id: string) => `/api/v1/tasks/${encodeURIComponent(id)}`;

export async function fetchTask(id: string): Promise<LoadResult<TaskDetail>> {
  return await loadJson(taskUrl(id), taskDetailSchema);
}

/** The outcome of a write: the new record's ID, or the reason it failed in plain words. */
type Failed = { kind: "failed"; message: string };
/** A saved write; `version` is the task's new version when the server reports it (edits). */
export type TaskWrite = { kind: "saved"; id: string; version: number | null } | Failed;

const UNREACHABLE: Failed = { kind: "failed", message: "Sage could not be reached. Try again." };
const STALE = "This task changed somewhere else. Reload to see the latest.";

/** The server's safe message (for example a refused dependency loop), or a general one. */
function failureMessage(body: unknown, status: number): string {
  if (typeof body === "object" && body !== null && "error" in body) {
    const { error } = body;
    if (typeof error === "object" && error !== null && "code" in error && "message" in error) {
      const { code, message } = error;
      if (code === "version_conflict") return STALE;
      if (typeof message === "string" && status !== 500) return message;
    }
  }
  return "Could not save. Try again.";
}

type SendInit = { method: "POST" | "PATCH" | "DELETE"; body?: unknown; isCreate?: boolean };
type Sent = { kind: "sent"; json: unknown } | Failed;

async function request(url: string, init: SendInit): Promise<Sent> {
  const { method, body, isCreate = false } = init;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  // A fresh key per create, so a retried request cannot make a second record.
  if (isCreate) headers["idempotency-key"] = crypto.randomUUID();
  const response = await apiFetch(url, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch(() => undefined);
  if (response === undefined) return UNREACHABLE;
  const { ok, status } = response;
  const json: unknown = await response.json().catch(() => undefined);
  if (!ok) return { kind: "failed", message: failureMessage(json, status) };
  return { kind: "sent", json };
}

/** What a write answers with: an id for creates, the new version for edits. */
const savedBodySchema = z.object({
  id: z.string().optional(),
  version: z.number().int().optional(),
});

async function send(url: string, init: SendInit): Promise<TaskWrite> {
  const sent = await request(url, init);
  if (sent.kind === "failed") return sent;
  const { json } = sent;
  const { data } = savedBodySchema.safeParse(json);
  const { id = "", version = null } = data ?? {};
  return { kind: "saved", id, version };
}

export async function createTask(body: Partial<CreateTaskBody>): Promise<TaskWrite> {
  return await send("/api/v1/tasks", { method: "POST", body, isCreate: true });
}

export async function updateTask(id: string, body: UpdateTaskBody): Promise<TaskWrite> {
  return await send(taskUrl(id), { method: "PATCH", body });
}

export async function deleteTask(id: string): Promise<TaskWrite> {
  return await send(taskUrl(id), { method: "DELETE" });
}

export async function addDependency(id: string, dependsOnId: string): Promise<TaskWrite> {
  return await send(`${taskUrl(id)}/dependencies`, { method: "POST", body: { dependsOnId } });
}

export async function removeDependency(id: string, dependsOnId: string): Promise<TaskWrite> {
  const url = `${taskUrl(id)}/dependencies/${encodeURIComponent(dependsOnId)}`;
  return await send(url, { method: "DELETE" });
}

export async function addComment(id: string, body: string): Promise<TaskWrite> {
  return await send(`${taskUrl(id)}/comments`, { method: "POST", body: { body }, isCreate: true });
}

/** The outcome of a bulk change: how many tasks it changed, or why it failed. */
export type BulkWrite = { kind: "saved"; count: number } | Failed;

export async function bulkChangeTasks(body: BulkTaskBody): Promise<BulkWrite> {
  const sent = await request("/api/v1/tasks/bulk", { method: "POST", body });
  if (sent.kind === "failed") return sent;
  const { json } = sent;
  const { data } = bulkTaskResultSchema.safeParse(json);
  return data === undefined
    ? { kind: "failed", message: "Could not save. Try again." }
    : { kind: "saved", count: data.count };
}

/** The outcome of converting a task: the project that gained the milestone, or why it failed. */
export type ConvertWrite = { kind: "saved"; projectId: string } | Failed;

export async function convertToMilestone(id: string, version: number): Promise<ConvertWrite> {
  const url = `${taskUrl(id)}/convert-to-milestone`;
  const sent = await request(url, { method: "POST", body: { version } });
  if (sent.kind === "failed") return sent;
  const { json } = sent;
  const { data } = convertTaskResultSchema.safeParse(json);
  return data === undefined
    ? { kind: "failed", message: "Could not save. Try again." }
    : { kind: "saved", projectId: data.projectId };
}
