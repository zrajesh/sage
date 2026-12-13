/**
 * Knowledge repository. Responsibility: SQL for collections, documents, versions, chunks and
 * chunk vectors. Every call runs inside withOwner, so row-level security scopes it to the owner.
 * Public: the functions below; no HTTP or business rules here.
 */
import type { DocumentItem } from "@/contracts/knowledge";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import type { Chunk } from "./chunk";

type DocumentRow = {
  id: string;
  title: string;
  source: "upload" | "url";
  source_url: string | null;
  collection_id: string | null;
  status: DocumentItem["status"];
  status_reason: string | null;
  media_type: string | null;
  byte_size: number | null;
  current_version: number;
  is_sensitive: boolean;
  chunk_count: number;
  created_at: Date;
  updated_at: Date;
};

function toItem(row: DocumentRow): DocumentItem {
  const { id, title, source, source_url: sourceUrl, collection_id: collectionId, status } = row;
  const { status_reason: statusReason, media_type: mediaType, byte_size: byteSize } = row;
  const { current_version: version, chunk_count: chunkCount, is_sensitive: isSensitive } = row;
  const { created_at: createdAt, updated_at: updatedAt } = row;
  return {
    id,
    title,
    source,
    sourceUrl,
    collectionId,
    status,
    statusReason,
    mediaType,
    byteSize,
    version,
    chunkCount,
    isSensitive,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

const DOCUMENT_SELECT = `
  select d.id, d.title, d.source, d.source_url, d.collection_id, d.status, d.status_reason,
    d.current_version, d.is_sensitive, d.created_at, d.updated_at, v.media_type, v.byte_size,
    (select count(*)::int from document_chunks c where c.version_id = v.id) as chunk_count
  from documents d
  left join document_versions v on v.document_id = d.id and v.version = d.current_version`;

export async function findDocument(tx: Tx, id: string): Promise<DocumentItem | undefined> {
  const [row] = await tx<DocumentRow[]>`${tx.unsafe(DOCUMENT_SELECT)} where d.id = ${id}`;
  return row === undefined ? undefined : toItem(row);
}

export async function listDocuments(
  tx: Tx,
  filter: { collectionId?: string | undefined; limit: number },
): Promise<DocumentItem[]> {
  const { collectionId, limit } = filter;
  const rows = await tx<DocumentRow[]>`${tx.unsafe(DOCUMENT_SELECT)}
    where (${collectionId ?? null}::uuid is null or d.collection_id = ${collectionId ?? null})
    order by d.created_at desc, d.id desc limit ${limit}`;
  return rows.map(toItem);
}

/** The document already holding these exact bytes, if any (KB-2: skip exact duplicates). */
export async function documentWithHash(tx: Tx, contentHash: string): Promise<string | undefined> {
  const [row] = await tx<{ document_id: string }[]>`
    select document_id from document_versions where content_hash = ${contentHash}`;
  return row?.document_id;
}

export async function documentWithUrl(tx: Tx, sourceUrl: string): Promise<string | undefined> {
  const [row] = await tx<{ id: string }[]>`
    select id from documents where source = 'url' and source_url = ${sourceUrl}
    order by created_at limit 1`;
  return row?.id;
}

/** False when the document is not visible to this owner. */
export async function setCollection(
  tx: Tx,
  input: { id: string; collectionId: string | null },
): Promise<boolean> {
  const { id, collectionId } = input;
  const rows = await tx`
    update documents set collection_id = ${collectionId}, updated_at = now()
    where id = ${id} returning id`;
  return rows.length > 0;
}

export async function collectionExists(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`select 1 from knowledge_collections where id = ${id}`;
  return rows.length > 0;
}

export async function insertDocument(
  tx: Tx,
  input: {
    userId: string;
    title: string;
    source: "upload" | "url";
    sourceUrl: string | null;
    collectionId: string | null;
  },
): Promise<string> {
  const { userId, title, source, sourceUrl, collectionId } = input;
  const id = uuidv7();
  await tx`
    insert into documents (id, user_id, title, source, source_url, collection_id, status)
    values (${id}, ${userId}, ${title}, ${source}, ${sourceUrl}, ${collectionId}, 'processing')`;
  return id;
}

export async function setStatus(
  tx: Tx,
  input: { id: string; status: DocumentItem["status"]; reason: string | null },
): Promise<void> {
  const { id, status, reason } = input;
  await tx`update documents set status = ${status}, status_reason = ${reason}, updated_at = now()
    where id = ${id}`;
}

/** Marks a document sensitive; it stays sensitive for every later version. */
export async function markSensitive(tx: Tx, id: string): Promise<void> {
  await tx`update documents set is_sensitive = true where id = ${id}`;
}

export type NewVersion = {
  userId: string;
  documentId: string;
  contentHash: string;
  storageKey: string;
  fileName: string;
  mediaType: string;
  byteSize: number;
  pageCount: number | null;
  extractedText: string | null;
};

/** Adds the next version, makes it current and stores its chunks. Returns the version id. */
export async function insertVersion(
  tx: Tx,
  input: { version: NewVersion; chunks: readonly Chunk[] },
): Promise<string> {
  const { version, chunks } = input;
  const { userId, documentId, contentHash, storageKey, fileName, mediaType } = version;
  const { byteSize, pageCount, extractedText } = version;
  const versionId = uuidv7();
  // Concurrent new versions of one document take turns, so each gets the next number.
  await tx`select id from documents where id = ${documentId} for update`;
  const [next] = await tx<{ version: number }[]>`
    select coalesce(max(version), 0) + 1 as version from document_versions
    where document_id = ${documentId}`;
  const number = next?.version ?? 1;
  await tx`
    insert into document_versions (id, user_id, document_id, version, content_hash, storage_key,
      file_name, media_type, byte_size, page_count, extracted_text)
    values (${versionId}, ${userId}, ${documentId}, ${number}, ${contentHash}, ${storageKey},
      ${fileName}, ${mediaType}, ${byteSize}, ${pageCount}, ${extractedText})`;
  await tx`update documents set current_version = ${number}, updated_at = now()
    where id = ${documentId}`;
  if (chunks.length > 0) {
    // One statement for all passages instead of one round trip each.
    await tx`
      insert into document_chunks (id, user_id, version_id, position, content, page, heading)
      select id, ${userId}, ${versionId}, position, content, page, heading
      from unnest(${chunks.map(() => uuidv7())}::uuid[], ${chunks.map(({ position }) => position)}::int[],
        ${chunks.map(({ content }) => content)}::text[], ${chunks.map(({ page }) => page)}::int[],
        ${chunks.map(({ heading }) => heading)}::text[])
        as passage(id, position, content, page, heading)`;
  }
  return versionId;
}

export type PendingPassages = {
  versionId: string;
  passages: { id: string; content: string }[];
};

/** The current version's passages that have no vector from this model yet, in reading order. */
export async function passagesWithoutVectors(
  tx: Tx,
  input: { documentId: string; model: string },
): Promise<PendingPassages | undefined> {
  const { documentId, model } = input;
  const [current] = await tx<{ id: string }[]>`
    select v.id from document_versions v
    join documents d on d.id = v.document_id and d.current_version = v.version
    where d.id = ${documentId}`;
  if (current === undefined) {
    return undefined;
  }
  const passages = await tx<{ id: string; content: string }[]>`
    select c.id, c.content from document_chunks c
    where c.version_id = ${current.id}
      and not exists (select 1 from document_embeddings e where e.chunk_id = c.id and e.model = ${model})
    order by c.position`;
  return { versionId: current.id, passages };
}

/**
 * Stores passage vectors in one statement. Passages deleted meanwhile are skipped, and vectors
 * stored by a concurrent run are kept.
 */
export async function insertPassageVectors(
  tx: Tx,
  input: { userId: string; model: string; vectors: { chunkId: string; vector: string }[] },
): Promise<void> {
  const { userId, model, vectors } = input;
  if (vectors.length === 0) {
    return;
  }
  await tx`
    insert into document_embeddings (chunk_id, user_id, model, embedding)
    select c.id, ${userId}, ${model}, item.embedding::vector
    from unnest(${vectors.map(({ chunkId }) => chunkId)}::uuid[],
      ${vectors.map(({ vector }) => vector)}::text[]) as item(chunk_id, embedding)
    join document_chunks c on c.id = item.chunk_id
    on conflict (chunk_id, model) do nothing`;
}

/** How many passages a version has (a full count means the document was cut at the cap). */
export async function passageCount(tx: Tx, versionId: string): Promise<number> {
  const [row] = await tx<{ n: number }[]>`
    select count(*)::int as n from document_chunks where version_id = ${versionId}`;
  return row?.n ?? 0;
}

/** True while the given version is still the document's current one. */
export async function isCurrentVersion(
  tx: Tx,
  input: { documentId: string; versionId: string },
): Promise<boolean> {
  const { documentId, versionId } = input;
  const rows = await tx`
    select 1 from document_versions v
    join documents d on d.id = v.document_id and d.current_version = v.version
    where d.id = ${documentId} and v.id = ${versionId}`;
  return rows.length > 0;
}

/** Deletes the document (cascading to versions, chunks and vectors); returns its storage keys. */
export async function deleteDocument(tx: Tx, id: string): Promise<string[] | undefined> {
  const keys = await tx<{ storage_key: string }[]>`
    select storage_key from document_versions where document_id = ${id}`;
  const deleted = await tx`delete from documents where id = ${id} returning id`;
  return deleted.length === 0 ? undefined : keys.map(({ storage_key: key }) => key);
}

export async function listCollections(tx: Tx) {
  return await tx<{ id: string; name: string; document_count: number; created_at: Date }[]>`
    select k.id, k.name, k.created_at,
      (select count(*)::int from documents d where d.collection_id = k.id) as document_count
    from knowledge_collections k order by lower(k.name)`;
}

/** Creates a collection; returns undefined when the owner already has one with that name. */
export async function insertCollection(
  tx: Tx,
  input: { userId: string; name: string },
): Promise<string | undefined> {
  const { userId, name } = input;
  const id = uuidv7();
  const rows = await tx`
    insert into knowledge_collections (id, user_id, name) values (${id}, ${userId}, ${name})
    on conflict (user_id, lower(name)) do nothing returning id`;
  return rows.length === 0 ? undefined : id;
}

/** The owner's collection with this name (any letter case), if there is one. */
export async function collectionIdByName(tx: Tx, name: string): Promise<string | undefined> {
  const rows = await tx<{ id: string }[]>`
    select id from knowledge_collections where lower(name) = lower(${name})`;
  return rows[0]?.id;
}

/** Removes every search vector of the document, in all versions and models. */
export async function deleteDocumentVectors(tx: Tx, documentId: string): Promise<void> {
  await tx`delete from document_embeddings e using document_chunks c, document_versions v
    where e.chunk_id = c.id and c.version_id = v.id and v.document_id = ${documentId}`;
}

/** Ready documents whose current passages lack vectors from this model, oldest first. */
/** Ready documents whose current version has passages without vectors from `model`, oldest first. */
export async function staleDocuments(
  tx: Tx,
  input: { model: string; limit: number },
): Promise<{ id: string; versionId: string }[]> {
  const { model, limit } = input;
  return await tx<{ id: string; versionId: string }[]>`
    select d.id, v.id as "versionId" from documents d
    join document_versions v on v.document_id = d.id and v.version = d.current_version
    where d.status = 'ready' and exists (
      select 1 from document_chunks c where c.version_id = v.id and not exists (
        select 1 from document_embeddings e where e.chunk_id = c.id and e.model = ${model}))
    order by d.created_at limit ${limit}`;
}

export async function currentOriginal(tx: Tx, documentId: string) {
  const [row] = await tx<{ storage_key: string; file_name: string; media_type: string }[]>`
    select v.storage_key, v.file_name, v.media_type from document_versions v
    join documents d on d.id = v.document_id and d.current_version = v.version
    where d.id = ${documentId}`;
  return row;
}

/** The collection linked to a project, if one was made for it. */
export async function collectionOfProject(tx: Tx, projectId: string) {
  const [row] = await tx<{ id: string; name: string; document_count: number; created_at: Date }[]>`
    select k.id, k.name, k.created_at,
      (select count(*)::int from documents d where d.collection_id = k.id) as document_count
    from knowledge_collections k where k.project_id = ${projectId}
    order by k.created_at, k.id limit 1`;
  return row;
}

/**
 * Serialises collection creation for one project within the transaction, so two first uploads at
 * once cannot each make a collection.
 */
export async function lockProjectCollection(tx: Tx, projectId: string): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtextextended(${`project-collection:${projectId}`}, 0))`;
}

/** Creates a project's collection; undefined when the owner already uses that name. */
export async function insertProjectCollection(
  tx: Tx,
  input: { userId: string; projectId: string; name: string },
): Promise<string | undefined> {
  const { userId, projectId, name } = input;
  const id = uuidv7();
  const rows = await tx`
    insert into knowledge_collections (id, user_id, project_id, name)
    values (${id}, ${userId}, ${projectId}, ${name})
    on conflict (user_id, lower(name)) do nothing returning id`;
  return rows.length === 0 ? undefined : id;
}

/** Whether any of these documents is marked sensitive (ids that are not the owner's never match). */
export async function hasSensitiveDocument(tx: Tx, ids: readonly string[]): Promise<boolean> {
  if (ids.length === 0) {
    return false;
  }
  const rows = await tx`
    select 1 from documents where is_sensitive and id = any(${[...ids]}::uuid[]) limit 1`;
  return rows.length > 0;
}
