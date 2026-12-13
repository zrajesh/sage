/**
 * Index maintenance (KB-8) and originals. Responsibility: rebuild a document's search vectors,
 * find and rebuild documents indexed with an older embedding model (on request, or queued from the
 * daily schedule as background work, ADR-108), and hand back a stored original for download.
 * Public: reindexDocument, reindexStale, queueStaleReindex, reindexIfStale, originalOf.
 */
import type { DocumentItem } from "@/contracts/knowledge";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import { nameUuid } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { existingResult, indexDocument, type Owner } from "./ingest";
import * as repository from "./repository";

const STALE_BATCH = 20;
const REINDEX_ATTEMPTS = 3;

/**
 * Drops the document's vectors and marks it processing, when it is ready or failed and has a stored
 * file. Undefined when the document is gone.
 */
async function beginReindex(tx: Tx, id: string): Promise<boolean | undefined> {
  const document = await repository.findDocument(tx, id);
  if (document === undefined) {
    return undefined;
  }
  const { status, mediaType } = document;
  if (mediaType === null || (status !== "ready" && status !== "failed")) {
    return false;
  }
  await repository.deleteDocumentVectors(tx, id);
  await repository.setStatus(tx, { id, status: "processing", reason: null });
  return true;
}

/** Drops every vector of the document and builds them again with the current model. */
export async function reindexDocument(owner: Owner, id: string): Promise<DocumentItem> {
  const { deps, userId } = owner;
  const isReindexable = await withOwner(deps.db, userId, (tx) => beginReindex(tx, id));
  if (isReindexable === undefined) {
    throw errors.notFound();
  }
  if (!isReindexable) {
    throw errors.conflict("not_reindexable", "Only a ready or failed document can be re-indexed.");
  }
  await indexDocument(owner, id);
  const { document } = await existingResult(owner, id);
  return document;
}

/**
 * Rebuilds ready documents whose current passages lack vectors from the current embedding model,
 * which is what happens after the model changes. Returns how many documents were rebuilt.
 */
export async function reindexStale(owner: Owner): Promise<number> {
  const { deps, userId } = owner;
  const { db, embeddings } = deps;
  const { id: model } = embeddings;
  const stale = await withOwner(db, userId, (tx) =>
    repository.staleDocuments(tx, { model, limit: STALE_BATCH }),
  );
  for (const { id } of stale) {
    await reindexDocument(owner, id);
  }
  return stale.length;
}

/**
 * Queues a re-index for each ready document whose vectors come from an older embedding model, at
 * most a batch at a time. The work's subject is named by the model and the version, so the same
 * re-index is queued once however often the schedule runs. Returns how many were newly queued.
 */
export async function queueStaleReindex(owner: Owner): Promise<number> {
  const { deps, userId } = owner;
  const { db, embeddings } = deps;
  const { id: model } = embeddings;
  return await withOwner(db, userId, async (tx) => {
    let queued = 0;
    for (const { id: documentId, versionId } of await repository.staleDocuments(tx, {
      model,
      limit: STALE_BATCH,
    })) {
      const isNew = await enqueueWorkflow(tx, {
        ...{ userId, kind: "document_indexing", maxAttempts: REINDEX_ATTEMPTS },
        subjectId: nameUuid(`reindex:${model}:${versionId}`),
        input: { documentId, versionId, reindex: "true" },
      });
      queued += isNew ? 1 : 0;
    }
    return queued;
  });
}

/**
 * Background re-index of one document (KB-8): rebuilds it only while it still lacks vectors from the
 * current model and is ready or failed. A document that is gone, busy or already rebuilt is left as
 * it is.
 */
export async function reindexIfStale(owner: Owner, documentId: string): Promise<void> {
  const { deps, userId } = owner;
  const { db, embeddings } = deps;
  const { id: model } = embeddings;
  const isStarted = await withOwner(db, userId, async (tx) => {
    const { passages = [] } =
      (await repository.passagesWithoutVectors(tx, { documentId, model })) ?? {};
    return passages.length > 0 && (await beginReindex(tx, documentId)) === true;
  });
  if (isStarted) {
    await indexDocument(owner, documentId);
  }
}

export type Original = { bytes: Uint8Array; fileName: string; mediaType: string };

/** The stored original of the current version; not found when it no longer exists. */
export async function originalOf(owner: Owner, id: string): Promise<Original> {
  const { deps, userId } = owner;
  const { db, files } = deps;
  const row = await withOwner(db, userId, (tx) => repository.currentOriginal(tx, id));
  if (row === undefined) {
    throw errors.notFound();
  }
  const { storage_key: key, file_name: fileName, media_type: mediaType } = row;
  const bytes = await files.get(key);
  if (bytes === undefined) {
    throw errors.notFound();
  }
  return { bytes, fileName, mediaType };
}
