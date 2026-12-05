/**
 * Knowledge base (KB-1 to KB-9, data model section 2): collections, documents, their versions,
 * the chunks of each version and the chunk vectors. The original file lives in the private file
 * store; the database keeps its storage key, hash and metadata. Vectors are search aids only.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./access";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";

export const DOCUMENT_SOURCES = ["upload", "url"] as const;
export const DOCUMENT_STATUSES = [
  "queued",
  "processing",
  "ready",
  "failed",
  "unsupported",
] as const;
export const DOCUMENT_MEDIA_TYPES = [
  "text/markdown",
  "text/plain",
  "application/pdf",
  "text/html",
] as const;

const vector1024 = customType<{ data: number[] }>({ dataType: () => "vector(1024)" });
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

export const knowledgeCollections = pgTable(
  "knowledge_collections",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    // Foreign key to (projects.id, user_id) with ON DELETE SET NULL (project_id), written by hand in
    // migration 0017 because the schema builder cannot name the column list for SET NULL.
    projectId: uuid("project_id"),
    name: text("name").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, name, projectId }) => [
    uniqueIndex("knowledge_collections_name").on(userId, sql`lower(${name})`),
    index("knowledge_collections_project").on(userId, projectId),
    check("knowledge_collections_name_check", sql`length(name) between 1 and 80`),
  ],
);

export const documents = pgTable(
  "documents",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    collectionId: uuid("collection_id").references(() => knowledgeCollections.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    source: text("source").notNull(),
    sourceUrl: text("source_url"),
    status: text("status").notNull().default("queued"),
    statusReason: text("status_reason"),
    currentVersion: integer("current_version").notNull().default(1),
    // Sensitive data (architecture 04), such as a chat export (MSG-2): every model call that reads
    // the document is labelled sensitive. Once set it stays set for later versions.
    isSensitive: boolean("is_sensitive").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, status, collectionId }) => [
    index("documents_user_status").on(userId, status),
    index("documents_collection").on(collectionId),
    check("documents_source_check", oneOf("source", DOCUMENT_SOURCES)),
    check("documents_status_check", oneOf("status", DOCUMENT_STATUSES)),
  ],
);

export const documentVersions = pgTable(
  "document_versions",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    // SHA-256 of the original bytes, hex. Same owner and hash means the same file (KB-2).
    contentHash: text("content_hash").notNull(),
    storageKey: text("storage_key").notNull(),
    fileName: text("file_name").notNull(),
    mediaType: text("media_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    pageCount: integer("page_count"),
    extractedText: text("extracted_text"),
    createdAt: createdAt(),
  },
  ({ userId, documentId, version, contentHash }) => [
    uniqueIndex("document_versions_unique").on(documentId, version),
    uniqueIndex("document_versions_hash").on(userId, contentHash),
    check("document_versions_media_check", oneOf("media_type", DOCUMENT_MEDIA_TYPES)),
  ],
);

export const documentChunks = pgTable(
  "document_chunks",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    versionId: uuid("version_id")
      .notNull()
      .references(() => documentVersions.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    content: text("content").notNull(),
    page: integer("page"),
    heading: text("heading"),
    search: tsvector("search").generatedAlwaysAs(sql`to_tsvector('simple', content)`),
    createdAt: createdAt(),
  },
  ({ versionId, position, search }) => [
    uniqueIndex("document_chunks_position").on(versionId, position),
    index("document_chunks_search").using("gin", search),
  ],
);

export const documentEmbeddings = pgTable(
  "document_embeddings",
  {
    chunkId: uuid("chunk_id")
      .notNull()
      .references(() => documentChunks.id, { onDelete: "cascade" }),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    embedding: vector1024("embedding").notNull(),
    createdAt: createdAt(),
  },
  ({ chunkId, model, embedding }) => [
    uniqueIndex("document_embeddings_unique").on(chunkId, model),
    index("document_embeddings_vector").using("hnsw", embedding.op("vector_cosine_ops")),
  ],
);
