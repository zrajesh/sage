/** Knowledge API calls from the browser, with validated responses. */
import { z } from "zod";
import {
  documentItemSchema,
  documentTextSchema,
  ingestResultSchema,
  searchResponseSchema,
  type DocumentItem,
  type DocumentText,
  type IngestResult,
  type SearchResponse,
} from "@/contracts/knowledge";
import { apiFetch } from "@/features/shell/api-fetch";

const documentListSchema = z.object({ items: z.array(documentItemSchema) });
const errorSchema = z.object({ error: z.object({ message: z.string() }) });

/** `result` is set when Sage accepted the request; otherwise `message` says why not. */
export type IngestOutcome = { result: IngestResult | undefined; message: string };

const failure = (message: string): IngestOutcome => ({ result: undefined, message });

async function outcomeOf(response: Response | undefined): Promise<IngestOutcome> {
  if (response === undefined) {
    return failure("Could not reach Sage. Check your connection.");
  }
  const body: unknown = await response.json().catch(() => undefined);
  if (response.ok) {
    const { success, data } = ingestResultSchema.safeParse(body);
    return success ? { result: data, message: "" } : failure("Unexpected answer.");
  }
  const { success, data } = errorSchema.safeParse(body);
  return failure(success ? data.error.message : "Something went wrong.");
}

export async function fetchDocuments(): Promise<DocumentItem[] | undefined> {
  const response = await apiFetch("/api/v1/knowledge/documents", { cache: "no-store" }).catch(
    () => undefined,
  );
  if (response?.ok !== true) {
    return undefined;
  }
  const { success, data } = documentListSchema.safeParse(await response.json());
  return success ? data.items : undefined;
}

export async function uploadDocument(file: File): Promise<IngestOutcome> {
  const form = new FormData();
  form.set("file", file);
  const response = await apiFetch("/api/v1/knowledge/documents", {
    method: "POST",
    body: form,
  }).catch(() => undefined);
  return await outcomeOf(response);
}

export async function addUrl(url: string): Promise<IngestOutcome> {
  const response = await apiFetch("/api/v1/knowledge/documents/url", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url }),
  }).catch(() => undefined);
  return await outcomeOf(response);
}

export async function retryDocument(id: string): Promise<IngestOutcome> {
  const response = await apiFetch(`/api/v1/knowledge/documents/${id}/retry`, {
    method: "POST",
  }).catch(() => undefined);
  return await outcomeOf(response);
}

export async function deleteDocument(id: string): Promise<boolean> {
  const response = await apiFetch(`/api/v1/knowledge/documents/${id}`, { method: "DELETE" }).catch(
    () => undefined,
  );
  return response?.ok === true;
}

/** Hybrid search; undefined when the search could not run. */
export async function searchKnowledge(query: string): Promise<SearchResponse | undefined> {
  const params = new URLSearchParams({ q: query });
  const response = await apiFetch(`/api/v1/knowledge/search?${params.toString()}`, {
    cache: "no-store",
  }).catch(() => undefined);
  if (response?.ok !== true) {
    return undefined;
  }
  const { success, data } = searchResponseSchema.safeParse(await response.json());
  return success ? data : undefined;
}

/** The document view's text; "missing" when it does not exist, undefined when loading failed. */
export async function fetchDocumentText(id: string): Promise<DocumentText | "missing" | undefined> {
  const response = await apiFetch(`/api/v1/knowledge/documents/${id}/text`, {
    cache: "no-store",
  }).catch(() => undefined);
  if (response === undefined) {
    return undefined;
  }
  const { status, ok } = response;
  if (status === 404) {
    return "missing";
  }
  if (!ok) {
    return undefined;
  }
  const { success, data } = documentTextSchema.safeParse(await response.json());
  return success ? data : undefined;
}

/** Rebuilds the document's search index; true when it is ready again. */
export async function reindexDocument(id: string): Promise<boolean> {
  const response = await apiFetch(`/api/v1/knowledge/documents/${id}/reindex`, {
    method: "POST",
  }).catch(() => undefined);
  if (response?.ok !== true) {
    return false;
  }
  const { success, data } = documentItemSchema.safeParse(await response.json());
  return success && data.status === "ready";
}
