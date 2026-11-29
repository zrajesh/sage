/**
 * Knowledge endpoints (architecture 02: /knowledge/collections, /knowledge/documents).
 * Public: listCollectionsResponse, createCollectionResponse, listDocumentsResponse,
 * uploadDocumentResponse, ingestUrlResponse, documentResponse, deleteDocumentResponse,
 * retryDocumentResponse, searchResponse, documentTextResponse, reindexDocumentResponse,
 * reindexStaleResponse, originalResponse, summaryResponse. Writes check the origin and are rate limited per owner.
 */
import { z } from "zod";
import {
  createCollectionBodySchema,
  ingestUrlBodySchema,
  moveDocumentBodySchema,
  MAX_DOCUMENT_BYTES,
  MAX_SEARCH_QUERY,
} from "@/contracts/knowledge";
import { getChatModel } from "@/server/modules/chat/runtime";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import {
  collectionsOf,
  createCollection,
  documentsOf,
  moveDocument,
  removeDocument,
  searchKnowledge,
} from "./library";
import { originalOf, reindexDocument, reindexStale } from "./maintenance";
import { loadDocumentText } from "./reading";
import { summarizeDocument } from "./summary";
import { findDocument } from "./repository";
import { ingestUpload } from "./ingest";
import { retryDocument } from "./retry";
import { knowledgeOwner } from "./runtime";
import { ingestUrl } from "./url-ingest";

type Input = { request: Request; userId: string };
type ByIdInput = Input & { id: string };

const FORM_OVERHEAD_BYTES = 64 * 1024;

async function guardWrite(input: Input & { bucket: string; limit: number }): Promise<void> {
  const { request, userId, bucket, limit } = input;
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `knowledge:${bucket}:${userId}`,
    limit,
    windowSeconds: 600,
  });
}

function documentId(id: string): string {
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  return id;
}

function optionalCollection(value: unknown): string | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const { success, data } = z.uuid().safeParse(value);
  if (!success) {
    throw errors.invalidInput("That collection does not exist.", { fields: ["collectionId"] });
  }
  return data;
}

export async function listCollectionsResponse({ userId }: Input): Promise<Response> {
  return Response.json({ items: await collectionsOf(knowledgeOwner(userId)) });
}

export async function createCollectionResponse(input: Input): Promise<Response> {
  const { request, userId } = input;
  await guardWrite({ request, userId, bucket: "collections", limit: 30 });
  const { success, data } = createCollectionBodySchema.safeParse(
    await request.json().catch(() => undefined),
  );
  if (!success) {
    throw errors.invalidInput("A collection needs a name of up to 80 characters.");
  }
  const { name } = data;
  return Response.json(await createCollection(knowledgeOwner(userId), name), { status: 201 });
}

export async function listDocumentsResponse({ request, userId }: Input): Promise<Response> {
  const collectionId = optionalCollection(new URL(request.url).searchParams.get("collectionId"));
  const items = await documentsOf(knowledgeOwner(userId), {
    collectionId: collectionId ?? undefined,
  });
  return Response.json({ items });
}

export async function uploadDocumentResponse(input: Input): Promise<Response> {
  const { request, userId } = input;
  await guardWrite({ request, userId, bucket: "upload", limit: 30 });
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_DOCUMENT_BYTES + FORM_OVERHEAD_BYTES) {
    throw errors.invalidInput("That file is empty or larger than 10 MB.");
  }
  const form = await request.formData().catch(() => undefined);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    throw errors.invalidInput("Choose a file to upload.", { fields: ["file"] });
  }
  const { name } = file;
  const result = await ingestUpload(knowledgeOwner(userId), {
    fileName: name,
    bytes: new Uint8Array(await file.arrayBuffer()),
    collectionId: optionalCollection(form?.get("collectionId")),
  });
  const { outcome } = result;
  return Response.json(result, { status: outcome === "duplicate" ? 200 : 201 });
}

export async function ingestUrlResponse(input: Input): Promise<Response> {
  const { request, userId } = input;
  await guardWrite({ request, userId, bucket: "url", limit: 30 });
  const { success, data } = ingestUrlBodySchema.safeParse(
    await request.json().catch(() => undefined),
  );
  if (!success) {
    throw errors.invalidInput("Enter a web address.", { fields: ["url"] });
  }
  const { url, collectionId } = data;
  const result = await ingestUrl(knowledgeOwner(userId), {
    url,
    collectionId: collectionId ?? null,
  });
  const { outcome } = result;
  return Response.json(result, { status: outcome === "duplicate" ? 200 : 201 });
}

export async function documentResponse(input: ByIdInput): Promise<Response> {
  const { userId, id } = input;
  const document = await withOwner(getDb(), userId, (tx) => findDocument(tx, documentId(id)));
  if (document === undefined) {
    throw errors.notFound();
  }
  return Response.json(document);
}

export async function deleteDocumentResponse(input: ByIdInput): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite({ request, userId, bucket: "delete", limit: 120 });
  await removeDocument(knowledgeOwner(userId), documentId(id));
  return Response.json({ status: "deleted" });
}

/** PATCH /knowledge/documents/:id with { collectionId }: move it into a collection or none. */
export async function moveDocumentResponse(input: ByIdInput): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite({ request, userId, bucket: "move", limit: 120 });
  const { success, data } = moveDocumentBodySchema.safeParse(
    await request.json().catch(() => undefined),
  );
  if (!success) {
    throw errors.invalidInput("Choose a collection.", { fields: ["collectionId"] });
  }
  const { collectionId } = data;
  return Response.json(
    await moveDocument(knowledgeOwner(userId), { id: documentId(id), collectionId }),
  );
}

export async function retryDocumentResponse(input: ByIdInput): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite({ request, userId, bucket: "retry", limit: 30 });
  return Response.json(await retryDocument(knowledgeOwner(userId), documentId(id)));
}

/** GET /knowledge/search?q=&collectionId=. Rate limited: every search embeds the query. */
export async function searchResponse({ request, userId }: Input): Promise<Response> {
  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q") ?? "").trim();
  if (query === "" || query.length > MAX_SEARCH_QUERY) {
    throw errors.invalidInput("Search for up to 500 characters.", { fields: ["q"] });
  }
  const collectionId = optionalCollection(searchParams.get("collectionId"));
  await enforceRateLimit(getDb(), {
    bucket: `knowledge:search:${userId}`,
    limit: 120,
    windowSeconds: 600,
  });
  const filter = { collectionId: collectionId ?? undefined };
  return Response.json(await searchKnowledge(knowledgeOwner(userId), { query, filter }));
}

/** GET /knowledge/documents/{id}/text: metadata and passages for the document view. */
export async function documentTextResponse(input: ByIdInput): Promise<Response> {
  const { userId, id } = input;
  const text = await withOwner(getDb(), userId, (tx) => loadDocumentText(tx, documentId(id)));
  if (text === undefined) {
    throw errors.notFound();
  }
  return Response.json(text);
}

export async function reindexDocumentResponse(input: ByIdInput): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite({ request, userId, bucket: "reindex", limit: 30 });
  return Response.json(await reindexDocument(knowledgeOwner(userId), documentId(id)));
}

/** POST /knowledge/reindex: rebuilds documents indexed with an older embedding model (KB-8). */
export async function reindexStaleResponse(input: Input): Promise<Response> {
  const { request, userId } = input;
  await guardWrite({ request, userId, bucket: "reindex", limit: 30 });
  return Response.json({ reindexed: await reindexStale(knowledgeOwner(userId)) });
}

/**
 * GET /knowledge/documents/{id}/original: the stored original as a download. Only PDFs keep their
 * type; everything else is sent as plain text so a stored web page can never run in the app.
 */
export async function originalResponse(input: ByIdInput): Promise<Response> {
  const { userId, id } = input;
  const { bytes, fileName, mediaType } = await originalOf(knowledgeOwner(userId), documentId(id));
  const type = mediaType === "application/pdf" ? mediaType : "text/plain; charset=utf-8";
  const body = new Blob([bytes.slice()], { type });
  return new Response(body, {
    headers: {
      "content-type": type,
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "cache-control": "private, no-store",
    },
  });
}

/** POST /knowledge/documents/{id}/summary: a short summary from the model (KB-7). */
export async function summaryResponse(input: ByIdInput): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite({ request, userId, bucket: "summary", limit: 30 });
  const model = getChatModel();
  return Response.json(
    await summarizeDocument(knowledgeOwner(userId), { id: documentId(id), model }),
  );
}
