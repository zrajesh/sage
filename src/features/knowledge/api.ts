/** Knowledge API calls from the browser, with validated responses. */
import * as z from "zod/mini";
import {
  collectionSchema,
  documentItemSchema,
  documentTextSchema,
  ingestResultSchema,
  searchResponseSchema,
  summaryResponseSchema,
  type Collection,
  type DocumentItem,
  type DocumentText,
  type IngestResult,
  type SearchResponse,
  type SummaryResponse,
} from "@/contracts/knowledge";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

/** Exported for the page's server-loaded first answer (ADR-146). */
export const documentItems = z.pipe(
  z.object({ items: z.array(documentItemSchema) }),
  z.transform(({ items }) => items),
);
export const collectionItems = z.pipe(
  z.object({ items: z.array(collectionSchema) }),
  z.transform(({ items }) => items),
);

/** Query string for an optional collection filter, empty when showing everything. */
const inCollection = (collectionId: string | undefined, extra: Record<string, string> = {}) => {
  const params = new URLSearchParams(extra);
  if (collectionId !== undefined) params.set("collectionId", collectionId);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
};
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

export async function fetchDocuments(collectionId?: string): Promise<LoadResult<DocumentItem[]>> {
  return await loadJson(`/api/v1/knowledge/documents${inCollection(collectionId)}`, documentItems);
}

export async function uploadDocument(file: File, collectionId?: string): Promise<IngestOutcome> {
  const form = new FormData();
  form.set("file", file);
  if (collectionId !== undefined) form.set("collectionId", collectionId);
  const response = await apiFetch("/api/v1/knowledge/documents", {
    method: "POST",
    body: form,
  }).catch(() => undefined);
  return await outcomeOf(response);
}

export async function addUrl(url: string, collectionId?: string): Promise<IngestOutcome> {
  const response = await apiFetch("/api/v1/knowledge/documents/url", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url, collectionId }),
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

/** Hybrid search. */
export async function searchKnowledge(
  query: string,
  collectionId?: string,
): Promise<LoadResult<SearchResponse>> {
  return await loadJson(
    `/api/v1/knowledge/search${inCollection(collectionId, { q: query })}`,
    searchResponseSchema,
  );
}

/** The document view's text; a failure with status 404 means the document does not exist. */
export async function fetchDocumentText(id: string): Promise<LoadResult<DocumentText>> {
  return await loadJson(`/api/v1/knowledge/documents/${id}/text`, documentTextSchema);
}

/** Rebuilds the document's search index; true when it is ready again. */
export async function reindexDocument(id: string): Promise<boolean> {
  const response = await apiFetch(`/api/v1/knowledge/documents/${id}/reindex`, {
    method: "POST",
  }).catch(() => undefined);
  if (response?.ok !== true) {
    return false;
  }
  const { success, data } = documentItemSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success && data.status === "ready";
}

export async function fetchCollections(): Promise<LoadResult<Collection[]>> {
  return await loadJson("/api/v1/knowledge/collections", collectionItems);
}

/** `collection` is set when it was created; otherwise `message` says why not. */
export async function createCollection(
  name: string,
): Promise<{ collection: Collection | undefined; message: string }> {
  const response = await apiFetch("/api/v1/knowledge/collections", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  }).catch(() => undefined);
  if (response === undefined) {
    return { collection: undefined, message: "Could not reach Sage. Check your connection." };
  }
  const body: unknown = await response.json().catch(() => undefined);
  const { success: isCollection, data: collection } = collectionSchema.safeParse(body);
  if (response.ok && isCollection) {
    return { collection, message: "" };
  }
  const { success: isError, data: failure } = errorSchema.safeParse(body);
  return {
    collection: undefined,
    message: isError ? failure.error.message : "Something went wrong.",
  };
}

/** Asks for a summary; undefined when Sage could not be reached or answered unexpectedly. */
export async function summarizeDocument(id: string): Promise<SummaryResponse | undefined> {
  const response = await apiFetch(`/api/v1/knowledge/documents/${id}/summary`, {
    method: "POST",
  }).catch(() => undefined);
  if (response?.ok !== true) {
    return undefined;
  }
  const { success, data } = summaryResponseSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? data : undefined;
}

/** Moves a document into a collection (null: none); true when Sage saved it. */
export async function moveDocument(id: string, collectionId: string | null): Promise<boolean> {
  const response = await apiFetch(`/api/v1/knowledge/documents/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ collectionId }),
  }).catch(() => undefined);
  return response?.ok === true;
}
