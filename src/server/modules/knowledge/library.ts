/**
 * Knowledge library. Responsibility: collections, document lists and hard deletion.
 * Public: removeDocument, documentsOf, collectionsOf, createCollection.
 */
import type { Collection } from "@/contracts/knowledge";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import type { Owner } from "./ingest";
import * as repository from "./repository";

/** Hard delete (data model rule): rows cascade, then the stored originals are removed. */
export async function removeDocument(owner: Owner, id: string): Promise<void> {
  const { deps, userId } = owner;
  const { db, files } = deps;
  const keys = await withOwner(db, userId, (tx) => repository.deleteDocument(tx, id));
  if (keys === undefined) {
    throw errors.notFound();
  }
  await Promise.all(keys.map((key) => files.remove(key)));
}

export async function documentsOf(owner: Owner, filter: { collectionId?: string | undefined }) {
  const { deps, userId } = owner;
  const { collectionId } = filter;
  return await withOwner(deps.db, userId, (tx) =>
    repository.listDocuments(tx, { collectionId, limit: 200 }),
  );
}

export async function collectionsOf(owner: Owner): Promise<Collection[]> {
  const { deps, userId } = owner;
  const rows = await withOwner(deps.db, userId, (tx) => repository.listCollections(tx));
  return rows.map(({ id, name, document_count: documentCount, created_at: createdAt }) => ({
    id,
    name,
    documentCount,
    createdAt: createdAt.toISOString(),
  }));
}

export async function createCollection(owner: Owner, name: string): Promise<Collection> {
  const { deps, userId } = owner;
  const id = await withOwner(deps.db, userId, (tx) =>
    repository.insertCollection(tx, { userId, name }),
  );
  if (id === undefined) {
    throw errors.conflict("collection_exists", "A collection with that name already exists.");
  }
  return { id, name, documentCount: 0, createdAt: new Date().toISOString() };
}
