/** Memory API calls from the browser, with validated responses. */
import * as z from "zod/mini";
import {
  candidateListSchema,
  createMemoryResultSchema,
  memoryListSchema,
  type CandidateItem,
  memoryHistorySchema,
  type MemoryDetail,
  type MemoryHistory,
  type MemoryItem,
} from "@/contracts/memory";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

export type MemoryFilter = {
  type?: string;
  trust?: string;
  /** A project ID: only memories linked to that project. */
  project?: string;
  status?: string;
  q?: string;
};

/** The memory list as the screens use it; also validates the page's server-loaded first answer. */
export const memoryItems = z.pipe(
  memoryListSchema,
  z.transform(({ items }: z.output<typeof memoryListSchema>) => items),
);
export const candidateItems = z.pipe(
  candidateListSchema,
  z.transform(({ items }: z.output<typeof candidateListSchema>) => items),
);

export async function fetchMemories(
  filter: MemoryFilter = {},
): Promise<LoadResult<MemoryDetail[]>> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) {
    if (value !== "") params.set(key, value);
  }
  const query = params.size === 0 ? "" : `?${params.toString()}`;
  return await loadJson(`/api/v1/memories${query}`, memoryItems);
}

export type NewMemory = {
  content: string;
  memoryType: MemoryItem["memoryType"];
  validFrom?: string | undefined;
  validUntil?: string | undefined;
};

/** Adds a memory: "duplicate" when the same words are already kept (MEM-5). */
export async function createMemory(input: NewMemory): Promise<"created" | "duplicate" | "failed"> {
  const response = await apiFetch("/api/v1/memories", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  }).catch(() => undefined);
  if (response?.ok !== true) {
    return "failed";
  }
  const { success, data } = createMemoryResultSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? data.outcome : "failed";
}

export async function deleteMemory(id: string): Promise<boolean> {
  const response = await apiFetch(`/api/v1/memories/${id}`, { method: "DELETE" }).catch(
    () => undefined,
  );
  return response?.ok === true;
}

export async function fetchCandidates(): Promise<LoadResult<CandidateItem[]>> {
  return await loadJson("/api/v1/memories/candidates", candidateItems);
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
