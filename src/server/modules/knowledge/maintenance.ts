/**
 * Index maintenance (KB-8) and originals. Responsibility: rebuild a document's search vectors,
 * find and rebuild documents indexed with an older embedding model, and hand back a stored
 * original for download. Public: reindexDocument, reindexStale, originalOf.
 */
import type { DocumentItem } from "@/contracts/knowledge";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { existingResult, indexDocument, type Owner } from "./ingest";
import * as repository from "./repository";

const STALE_BATCH = 20;

/** Drops every vector of the document and builds them again with the current model. */
export async function reindexDocument(owner: Owner, id: string): Promise<DocumentItem> {
  const { deps, userId } = owner;
  const isReindexable = await withOwner(deps.db, userId, async (tx) => {
    const document = await repository.findDocument(tx, id);
    if (document === undefined) {
      throw errors.notFound();
    }
    const { status, mediaType } = document;
    if (mediaType === null || (status !== "ready" && status !== "failed")) {
      return false;
    }
    await repository.deleteDocumentVectors(tx, id);
    await repository.setStatus(tx, { id, status: "processing", reason: null });
    return true;
  });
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
    repository.staleDocumentIds(tx, { model, limit: STALE_BATCH }),
  );
  for (const id of stale) {
    await reindexDocument(owner, id);
  }
  return stale.length;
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
