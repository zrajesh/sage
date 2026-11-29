/** Memory API calls from the browser, with validated responses. */
import { memoryListSchema, type MemoryItem } from "@/contracts/memory";
import { apiFetch } from "@/features/shell/api-fetch";

export async function fetchMemories(): Promise<MemoryItem[] | undefined> {
  const response = await apiFetch("/api/v1/memories", { cache: "no-store" }).catch(() => undefined);
  if (response?.ok !== true) {
    return undefined;
  }
  const { success, data } = memoryListSchema.safeParse(await response.json());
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
