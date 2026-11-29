/** Memory API calls from the browser, with validated responses. */
import {
  candidateListSchema,
  memoryListSchema,
  type CandidateItem,
  memoryHistorySchema,
  type MemoryDetail,
  type MemoryHistory,
  type MemoryItem,
} from "@/contracts/memory";
import { apiFetch } from "@/features/shell/api-fetch";

export type MemoryFilter = { type?: string; trust?: string; q?: string };

export async function fetchMemories(
  filter: MemoryFilter = {},
): Promise<MemoryDetail[] | undefined> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) {
    if (value !== "") params.set(key, value);
  }
  const query = params.size === 0 ? "" : `?${params.toString()}`;
  const response = await apiFetch(`/api/v1/memories${query}`, { cache: "no-store" }).catch(
    () => undefined,
  );
  if (response?.ok !== true) {
    return undefined;
  }
  const { success, data } = memoryListSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? data.items : undefined;
}

export async function createMemory(input: {
  content: string;
  memoryType: MemoryItem["memoryType"];
}): Promise<boolean> {
  const response = await apiFetch("/api/v1/memories", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  }).catch(() => undefined);
  return response?.ok === true;
}

export async function deleteMemory(id: string): Promise<boolean> {
  const response = await apiFetch(`/api/v1/memories/${id}`, { method: "DELETE" }).catch(
    () => undefined,
  );
  return response?.ok === true;
}

export async function fetchCandidates(): Promise<CandidateItem[] | undefined> {
  const response = await apiFetch("/api/v1/memories/candidates", { cache: "no-store" }).catch(
    () => undefined,
  );
  if (response?.ok !== true) {
    return undefined;
  }
  const { success, data } = candidateListSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? data.items : undefined;
}

export async function decideCandidate(input: {
  id: string;
  decision: "accept" | "reject";
  content?: string;
}): Promise<boolean> {
  const { id, ...body } = input;
  const response = await apiFetch(`/api/v1/memories/candidates/${id}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => undefined);
  return response?.ok === true;
}

export async function fetchHistory(id: string): Promise<MemoryHistory | undefined> {
  const response = await apiFetch(`/api/v1/memories/${id}`, { cache: "no-store" }).catch(
    () => undefined,
  );
  if (response?.ok !== true) {
    return undefined;
  }
  const { success, data } = memoryHistorySchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? data : undefined;
}

export async function editMemory(input: { id: string; content: string }): Promise<boolean> {
  const { id, content } = input;
  const response = await apiFetch(`/api/v1/memories/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content }),
  }).catch(() => undefined);
  return response?.ok === true;
}

export async function expireMemory(id: string): Promise<boolean> {
  const response = await apiFetch(`/api/v1/memories/${id}/expire`, { method: "POST" }).catch(
    () => undefined,
  );
  return response?.ok === true;
}
