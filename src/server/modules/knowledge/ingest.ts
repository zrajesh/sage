/**
 * Knowledge ingestion (KB-1 to KB-4). Responsibility: take an upload or a URL through hashing,
 * duplicate check, extraction, storage of the original, chunking and indexing, recording a status
 * the owner can see at every step. Public: ingest, ingestUpload, recordFailure, indexDocument, existingResult,
 * type Owner, type KnowledgeDeps, type Incoming. URL ingestion lives in url-ingest.ts.
 * Document text is untrusted data: it is stored and indexed, never followed as instructions, and
 * never creates memories. Indexing runs after the document is saved, so an embedding failure
 * leaves a visible "failed" document with Retry instead of losing the upload.
 * Indexing is durable background work (ADR-041): a `document_indexing` record is written with the
 * version, the request runs it at once, and the dispatcher finishes it if the request stopped.
 */
import { createHash } from "node:crypto";
import { MAX_DOCUMENT_BYTES, type IngestResult } from "@/contracts/knowledge";
import type { Db } from "@/server/platform/db/tx";
import { vectorLiteral } from "@/server/platform/db/vector";
import { withOwner } from "@/server/platform/db/with-owner";
import type { EmbeddingProvider } from "@/server/platform/embeddings/types";
import type { FileStore } from "@/server/platform/files/types";
import { errors } from "@/server/platform/http/api-error";
import { log } from "@/server/platform/http/logger";
import { enqueueWorkflow, runWorkflowNow } from "@/server/modules/workflows/service";
import type { PageFetcher } from "@/server/platform/net/guarded-fetch";
import { chunkDocument, MAX_CHUNKS } from "./chunk";
import { extractDocument, type Extraction } from "./extract";
import * as repository from "./repository";

export type KnowledgeDeps = {
  db: Db;
  files: FileStore;
  embeddings: EmbeddingProvider;
  fetcher: PageFetcher;
};

const INDEX_FAILED = "The search index could not be built. Try again.";
const TRUNCATED = `Very long document: only the first ${MAX_CHUNKS} passages can be searched.`;
export const MAX_TITLE = 200;
const UNIQUE_VIOLATION = "23505";
/** The dispatcher waits this long before taking over indexing the uploading request did not run. */
const INDEXING_TAKEOVER_SECONDS = 300;
const INDEXING_ATTEMPTS = 3;

export type Owner = { deps: KnowledgeDeps; userId: string };

export type Incoming = {
  fileName: string;
  bytes: Uint8Array;
  declaredType?: string | undefined;
  source: "upload" | "url";
  sourceUrl: string | null;
  collectionId: string | null;
};

const hashOf = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function titleFor(input: { title: string | undefined; fileName: string }): string {
  const { title, fileName } = input;
  const fallback = fileName.replace(/\.[a-z0-9]{1,8}$/i, "") || fileName;
  return (title ?? fallback).slice(0, MAX_TITLE);
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === UNIQUE_VIOLATION;
}

export async function existingResult(owner: Owner, documentId: string): Promise<IngestResult> {
  const { deps, userId } = owner;
  const document = await withOwner(deps.db, userId, (tx) =>
    repository.findDocument(tx, documentId),
  );
  if (document === undefined) {
    throw errors.notFound();
  }
  return { outcome: "duplicate", document };
}

const EMBED_BATCH = 32;

/** Embeds the passages in batches, outside any transaction, so no connection waits on the provider. */
async function embedPassages(
  embeddings: EmbeddingProvider,
  passages: readonly { id: string; content: string }[],
): Promise<{ chunkId: string; vector: string }[]> {
  const vectors: { chunkId: string; vector: string }[] = [];
  for (let start = 0; start < passages.length; start += EMBED_BATCH) {
    const batch = passages.slice(start, start + EMBED_BATCH);
    const embedded = await embeddings.embed(batch.map(({ content }) => content));
    for (const [index, { id }] of batch.entries()) {
      const vector = embedded[index];
      if (vector === undefined) {
        throw new Error("embedding provider returned too few vectors");
      }
      vectors.push({ chunkId: id, vector: vectorLiteral(vector) });
    }
  }
  return vectors;
}

/**
 * Builds the search vectors; on failure the document is marked failed with a retry reason. When a
 * newer version arrives while this one is embedded, its own indexing sets the status instead.
 */
export async function indexDocument(owner: Owner, documentId: string): Promise<void> {
  const { deps, userId } = owner;
  const { db, embeddings } = deps;
  const { id: model } = embeddings;
  try {
    const pending = await withOwner(db, userId, (tx) =>
      repository.passagesWithoutVectors(tx, { documentId, model }),
    );
    if (pending === undefined) {
      return;
    }
    const { versionId, passages } = pending;
    const vectors = await embedPassages(embeddings, passages);
    await withOwner(db, userId, async (tx) => {
      await repository.insertPassageVectors(tx, { userId, model, vectors });
      if (await repository.isCurrentVersion(tx, { documentId, versionId })) {
        const isTruncated = (await repository.passageCount(tx, versionId)) >= MAX_CHUNKS;
        const reason = isTruncated ? TRUNCATED : null;
        await repository.setStatus(tx, { id: documentId, status: "ready", reason });
      }
    });
  } catch (error) {
    log("error", "knowledge.index_failed", {
      documentId,
      cause: error instanceof Error ? error.name : "unknown",
    });
    await withOwner(db, userId, (tx) =>
      repository.setStatus(tx, { id: documentId, status: "failed", reason: INDEX_FAILED }),
    );
  }
}

async function saveVersion(
  owner: Owner,
  input: {
    incoming: Incoming;
    extraction: Extract<Extraction, { kind: "extracted" }>;
    existingId: string | undefined;
  },
): Promise<{ documentId: string; versionId: string; isNew: boolean } | { duplicateOf: string }> {
  const { deps, userId } = owner;
  const { incoming, extraction, existingId } = input;
  const { fileName, bytes, source, sourceUrl, collectionId } = incoming;
  const contentHash = hashOf(bytes);
  const { mediaType, pages, pageCount, title, isSensitive } = extraction.value;
  const { files, db } = deps;
  const storageKey = await files.put(bytes);
  try {
    return await withOwner(db, userId, async (tx) => {
      const documentId =
        existingId ??
        (await repository.insertDocument(tx, {
          userId,
          title: titleFor({ title, fileName }),
          source,
          sourceUrl,
          collectionId,
        }));
      const versionId = await repository.insertVersion(tx, {
        version: {
          userId,
          documentId,
          contentHash,
          storageKey,
          fileName: fileName.slice(0, MAX_TITLE),
          mediaType,
          byteSize: bytes.byteLength,
          pageCount,
          extractedText: pages.map(({ text }) => text).join("\n\n"),
        },
        chunks: chunkDocument(pages),
      });
      await repository.setStatus(tx, { id: documentId, status: "processing", reason: null });
      if (isSensitive) {
        await repository.markSensitive(tx, documentId);
      }
      await enqueueWorkflow(tx, {
        userId,
        kind: "document_indexing",
        subjectId: versionId,
        input: { documentId, versionId },
        maxAttempts: INDEXING_ATTEMPTS,
        delaySeconds: INDEXING_TAKEOVER_SECONDS,
      });
      return { documentId, versionId, isNew: existingId === undefined };
    });
  } catch (error) {
    await files.remove(storageKey);
    if (!isUniqueViolation(error)) {
      throw error;
    }
    // A concurrent upload of the same bytes won the race: report it as the duplicate it is.
    const duplicateOf = await withOwner(db, userId, (tx) =>
      repository.documentWithHash(tx, contentHash),
    );
    if (duplicateOf === undefined) {
      throw error;
    }
    return { duplicateOf };
  }
}

/**
 * Records a document that has no usable content (unsupported file, page unavailable) so the owner
 * sees why. An existing document keeps its last good version and the attempt is an input error.
 */
export async function recordFailure(
  owner: Owner,
  input: {
    incoming: Incoming;
    existingId: string | undefined;
    status: "failed" | "unsupported";
    reason: string;
  },
): Promise<IngestResult> {
  const { deps, userId } = owner;
  const { incoming, existingId, status, reason } = input;
  const { fileName, source, sourceUrl, collectionId } = incoming;
  if (existingId !== undefined) {
    throw errors.invalidInput(reason);
  }
  const document = await withOwner(deps.db, userId, async (tx) => {
    const id = await repository.insertDocument(tx, {
      userId,
      // The full name, extension included, so the owner can tell which file was refused.
      title: fileName.slice(0, MAX_TITLE),
      source,
      sourceUrl,
      collectionId,
    });
    await repository.setStatus(tx, { id, status, reason });
    return await repository.findDocument(tx, id);
  });
  if (document === undefined) {
    throw errors.notFound();
  }
  return { outcome: "created", document };
}

export async function ingest(
  owner: Owner,
  input: { incoming: Incoming; existingId?: string | undefined },
): Promise<IngestResult> {
  const { deps, userId } = owner;
  const { incoming, existingId } = input;
  const { bytes, collectionId, fileName, declaredType } = incoming;
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_DOCUMENT_BYTES) {
    throw errors.invalidInput("That file is empty or larger than 10 MB.");
  }
  const duplicateOf = await withOwner(deps.db, userId, async (tx) => {
    if (collectionId !== null && !(await repository.collectionExists(tx, collectionId))) {
      throw errors.invalidInput("That collection does not exist.", { fields: ["collectionId"] });
    }
    return await repository.documentWithHash(tx, hashOf(bytes));
  });
  if (duplicateOf !== undefined) {
    return await existingResult(owner, duplicateOf);
  }
  const extraction = await extractDocument({ fileName, bytes, declaredType });
  if (extraction.kind === "unsupported") {
    const { reason } = extraction;
    return await recordFailure(owner, { incoming, existingId, status: "unsupported", reason });
  }
  const saved = await saveVersion(owner, { incoming, extraction, existingId });
  if ("duplicateOf" in saved) {
    return await existingResult(owner, saved.duplicateOf);
  }
  const { documentId, versionId, isNew } = saved;
  await runWorkflowNow(deps.db, {
    userId,
    kind: "document_indexing",
    subjectId: versionId,
    handler: () => indexDocument(owner, documentId),
  });
  const document = await withOwner(deps.db, userId, (tx) =>
    repository.findDocument(tx, documentId),
  );
  if (document === undefined) {
    throw errors.notFound();
  }
  return { outcome: isNew ? "created" : "new_version", document };
}

export async function ingestUpload(
  owner: Owner,
  input: { fileName: string; bytes: Uint8Array; collectionId: string | null },
): Promise<IngestResult> {
  const { fileName, bytes, collectionId } = input;
  return await ingest(owner, {
    incoming: { fileName, bytes, source: "upload", sourceUrl: null, collectionId },
  });
}
