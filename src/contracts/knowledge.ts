/** Knowledge base contracts shared by the API and the interface (KB-1 to KB-4). */
import * as z from "zod/mini";

/** Single file limit on free storage (PRD KB limits). */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_COLLECTION_NAME = 80;

export const DOCUMENT_STATUS_VALUES = [
  "queued",
  "processing",
  "ready",
  "failed",
  "unsupported",
] as const;

export const collectionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  documentCount: z.int().check(z.nonnegative()),
  createdAt: z.iso.datetime(),
});

export const documentItemSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  source: z.enum(["upload", "url"]),
  sourceUrl: z.nullable(z.string()),
  collectionId: z.nullable(z.uuid()),
  status: z.enum(DOCUMENT_STATUS_VALUES),
  /** Safe, owner-readable reason when failed or unsupported. */
  statusReason: z.nullable(z.string()),
  mediaType: z.nullable(z.string()),
  byteSize: z.nullable(z.int().check(z.nonnegative())),
  version: z.int().check(z.positive()),
  chunkCount: z.int().check(z.nonnegative()),
  /** Sensitive data such as a chat export (MSG-2); model calls reading it are labelled sensitive. */
  isSensitive: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

/** Outcome of an upload or URL ingestion: a new document, a new version, or a skipped duplicate. */
export const ingestResultSchema = z.object({
  outcome: z.enum(["created", "new_version", "duplicate"]),
  document: documentItemSchema,
});

/** A project's documents (design 04, section 8): its collection, once made, and what is filed there. */
export const projectDocumentsSchema = z.object({
  collection: z.nullable(collectionSchema),
  items: z.array(documentItemSchema),
});

export const createCollectionBodySchema = z.object({
  name: z.string().check(z.trim(), z.minLength(1), z.maxLength(MAX_COLLECTION_NAME)),
});

/** Move a document into a collection, or out of every collection with null. */
export const moveDocumentBodySchema = z.object({ collectionId: z.nullable(z.uuid()) });

export const ingestUrlBodySchema = z.object({
  url: z.string().check(z.trim(), z.minLength(1), z.maxLength(2000)),
  collectionId: z.optional(z.uuid()),
});

export type Collection = z.infer<typeof collectionSchema>;
export type DocumentItem = z.infer<typeof documentItemSchema>;
export type IngestResult = z.infer<typeof ingestResultSchema>;
export type ProjectDocuments = z.infer<typeof projectDocumentsSchema>;

export const MAX_SEARCH_QUERY = 500;

/** One passage found by knowledge search (KB-5); `chunkId` is the anchor a citation opens (KB-6). */
export const passageSchema = z.object({
  chunkId: z.uuid(),
  documentId: z.uuid(),
  title: z.string(),
  page: z.nullable(z.int().check(z.positive())),
  heading: z.nullable(z.string()),
  snippet: z.string(),
});

export const searchResponseSchema = z.object({
  items: z.array(passageSchema),
  /** Query words, for highlighting matches in the interface. */
  terms: z.array(z.string()),
});

export type Passage = z.infer<typeof passageSchema>;
export type SearchResponse = z.infer<typeof searchResponseSchema>;

/** One passage of a document in reading order; overlap with the previous passage is removed. */
export const readingPassageSchema = z.object({
  chunkId: z.uuid(),
  page: z.nullable(z.int().check(z.positive())),
  heading: z.nullable(z.string()),
  text: z.string(),
});

/** The document view (design 04, section 12): metadata and extracted text by passage. */
export const documentTextSchema = z.object({
  document: documentItemSchema,
  fileName: z.string(),
  pageCount: z.nullable(z.int().check(z.positive())),
  embeddingModel: z.nullable(z.string()),
  passages: z.array(readingPassageSchema),
});

export type ReadingPassage = z.infer<typeof readingPassageSchema>;
export type DocumentText = z.infer<typeof documentTextSchema>;

/** Outcome of Summarize (KB-7): the summary, or why there is none right now. */
export const summaryResponseSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), summary: z.string(), isPartial: z.boolean() }),
  z.object({ status: z.literal("quota"), resetAt: z.iso.datetime() }),
  z.object({ status: z.literal("unavailable") }),
]);

export type SummaryResponse = z.infer<typeof summaryResponseSchema>;

/** A document still "processing" after this long was interrupted (timeout or restart) and may be retried. */
export const STALE_PROCESSING_MS = 10 * 60 * 1000;

/** Failed documents and interrupted ones can be retried. */
export function isRetryable(
  item: Pick<DocumentItem, "status" | "updatedAt">,
  now: number,
): boolean {
  const { status, updatedAt } = item;
  if (status === "failed") return true;
  return status === "processing" && now - Date.parse(updatedAt) > STALE_PROCESSING_MS;
}
