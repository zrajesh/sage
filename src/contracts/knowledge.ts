/** Knowledge base contracts shared by the API and the interface (KB-1 to KB-4). */
import { z } from "zod";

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
  documentCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});

export const documentItemSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  source: z.enum(["upload", "url"]),
  sourceUrl: z.string().nullable(),
  collectionId: z.uuid().nullable(),
  status: z.enum(DOCUMENT_STATUS_VALUES),
  /** Safe, owner-readable reason when failed or unsupported. */
  statusReason: z.string().nullable(),
  mediaType: z.string().nullable(),
  byteSize: z.number().int().nonnegative().nullable(),
  version: z.number().int().positive(),
  chunkCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

/** Outcome of an upload or URL ingestion: a new document, a new version, or a skipped duplicate. */
export const ingestResultSchema = z.object({
  outcome: z.enum(["created", "new_version", "duplicate"]),
  document: documentItemSchema,
});

export const createCollectionBodySchema = z.object({
  name: z.string().trim().min(1).max(MAX_COLLECTION_NAME),
});

export const ingestUrlBodySchema = z.object({
  url: z.string().trim().min(1).max(2000),
  collectionId: z.uuid().optional(),
});

export type Collection = z.infer<typeof collectionSchema>;
export type DocumentItem = z.infer<typeof documentItemSchema>;
export type IngestResult = z.infer<typeof ingestResultSchema>;
