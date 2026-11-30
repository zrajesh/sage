/** Task API calls from the browser, with validated responses (design 04, section 6). */
import {
  taskDetailSchema,
  taskListSchema,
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
export type TaskWrite = { kind: "saved"; id: string } | { kind: "failed"; message: string };

const UNREACHABLE: TaskWrite = { kind: "failed", message: "Sage could not be reached. Try again." };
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

async function send(
  url: string,
  init: { method: "POST" | "PATCH" | "DELETE"; body?: unknown; isCreate?: boolean },
): Promise<TaskWrite> {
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
  const id = typeof json === "object" && json !== null && "id" in json ? json.id : "";
  return { kind: "saved", id: typeof id === "string" ? id : "" };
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
