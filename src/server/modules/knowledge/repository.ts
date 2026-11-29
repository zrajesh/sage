/**
 * Knowledge repository. Responsibility: SQL for collections, documents, versions, chunks and
 * chunk vectors. Every call runs inside withOwner, so row-level security scopes it to the owner.
 * Public: the functions below; no HTTP or business rules here.
 */
import type { DocumentItem } from "@/contracts/knowledge";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import type { EmbeddingProvider } from "@/server/platform/embeddings/types";
import type { Chunk } from "./chunk";

const EMBED_BATCH = 32;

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
  chunk_count: number;
  created_at: Date;
  updated_at: Date;
};

function toItem(row: DocumentRow): DocumentItem {
  const { id, title, source, source_url: sourceUrl, collection_id: collectionId, status } = row;
  const { status_reason: statusReason, media_type: mediaType, byte_size: byteSize } = row;
  const { current_version: version, chunk_count: chunkCount } = row;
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
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

const DOCUMENT_SELECT = `
  select d.id, d.title, d.source, d.source_url, d.collection_id, d.status, d.status_reason,
    d.current_version, d.created_at, d.updated_at, v.media_type, v.byte_size,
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
  for (const { position, content, page, heading } of chunks) {
    await tx`
      insert into document_chunks (id, user_id, version_id, position, content, page, heading)
      values (${uuidv7()}, ${userId}, ${versionId}, ${position}, ${content}, ${page}, ${heading})`;
  }
  return versionId;
}

/** Embeds the current version's chunks that have no vector for this model yet. Returns how many. */
export async function indexDocumentChunks(
  tx: Tx,
  input: { userId: string; documentId: string; embeddings: EmbeddingProvider },
): Promise<number> {
  const { userId, documentId, embeddings } = input;
  const { id: model } = embeddings;
  const rows = await tx<{ id: string; content: string }[]>`
    select c.id, c.content from document_chunks c
    join document_versions v on v.id = c.version_id
    join documents d on d.id = v.document_id and d.current_version = v.version
    where d.id = ${documentId}
      and not exists (select 1 from document_embeddings e where e.chunk_id = c.id and e.model = ${model})
    order by c.position`;
  for (let start = 0; start < rows.length; start += EMBED_BATCH) {
    const batch = rows.slice(start, start + EMBED_BATCH);
    const vectors = await embeddings.embed(batch.map(({ content }) => content));
    for (const [index, { id }] of batch.entries()) {
      const vector = vectors[index];
      if (vector === undefined) {
        throw new Error("embedding provider returned too few vectors");
      }
      await tx`
        insert into document_embeddings (chunk_id, user_id, model, embedding)
        values (${id}, ${userId}, ${model}, ${`[${vector.join(",")}]`}::vector)
        on conflict (chunk_id, model) do nothing`;
    }
  }
  return rows.length;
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

/** Removes every search vector of the document, in all versions and models. */
export async function deleteDocumentVectors(tx: Tx, documentId: string): Promise<void> {
  await tx`delete from document_embeddings e using document_chunks c, document_versions v
    where e.chunk_id = c.id and c.version_id = v.id and v.document_id = ${documentId}`;
}

/** Ready documents whose current passages lack vectors from this model, oldest first. */
export async function staleDocumentIds(
  tx: Tx,
  input: { model: string; limit: number },
): Promise<string[]> {
  const { model, limit } = input;
  const rows = await tx<{ id: string }[]>`
    select d.id from documents d
    join document_versions v on v.document_id = d.id and v.version = d.current_version
    where d.status = 'ready' and exists (
      select 1 from document_chunks c where c.version_id = v.id and not exists (
        select 1 from document_embeddings e where e.chunk_id = c.id and e.model = ${model}))
    order by d.created_at limit ${limit}`;
  return rows.map(({ id }) => id);
}

export async function currentOriginal(tx: Tx, documentId: string) {
  const [row] = await tx<{ storage_key: string; file_name: string; media_type: string }[]>`
    select v.storage_key, v.file_name, v.media_type from document_versions v
    join documents d on d.id = v.document_id and d.current_version = v.version
    where d.id = ${documentId}`;
  return row;
}
