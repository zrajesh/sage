/** Memories: what Sage knows about the owner (data model section 3). */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  check,
  foreignKey,
  customType,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./access";
import { conversationMessages, conversations } from "./conversations";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";

export const MEMORY_TYPES = ["profile", "episodic", "semantic", "project", "procedural"] as const;
export const MEMORY_TRUST = ["owner_stated", "observed", "inferred", "untrusted"] as const;
export const MEMORY_SENSITIVITY = ["public", "personal", "sensitive"] as const;
export const MEMORY_STATUSES = [
  "candidate",
  "active",
  "superseded",
  "expired",
  "rejected",
] as const;

const vector1024 = customType<{ data: number[] }>({ dataType: () => "vector(1024)" });
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

export const memories = pgTable(
  "memories",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    // Foreign key to (projects.id, user_id) with ON DELETE SET NULL (project_id), written by hand in
    // migration 0017 because the schema builder cannot name the column list for SET NULL.
    projectId: uuid("project_id"),
    supersedesId: uuid("supersedes_id").references((): AnyPgColumn => memories.id, {
      onDelete: "set null",
    }),
    content: text("content").notNull(),
    memoryType: text("memory_type").notNull(),
    trust: text("trust").notNull(),
    sensitivity: text("sensitivity").notNull().default("personal"),
    status: text("status").notNull().default("active"),
    validFrom: timestamp("valid_from", { withTimezone: true }),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    version: integer("version").notNull().default(1),
    search: tsvector("search").generatedAlwaysAs(sql`to_tsvector('simple', content)`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ id, userId, status, memoryType, search, projectId }) => [
    uniqueIndex("memories_id_owner").on(id, userId),
    index("memories_user_project")
      .on(userId, projectId)
      .where(sql`status = 'active'`),
    index("memories_user_status_type").on(userId, status, memoryType),
    index("memories_search").using("gin", search),
    check("memories_type_check", oneOf("memory_type", MEMORY_TYPES)),
    check("memories_trust_check", oneOf("trust", MEMORY_TRUST)),
    check("memories_sensitivity_check", oneOf("sensitivity", MEMORY_SENSITIVITY)),
    check("memories_status_check", oneOf("status", MEMORY_STATUSES)),
  ],
);

/** Search aid for a memory: one vector per memory and embedding model. Never the record itself. */
export const memoryEmbeddings = pgTable(
  "memory_embeddings",
  {
    memoryId: uuid("memory_id")
      .notNull()
      .references(() => memories.id, { onDelete: "cascade" }),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    embedding: vector1024("embedding").notNull(),
    createdAt: createdAt(),
  },
  ({ memoryId, model, embedding }) => [
    uniqueIndex("memory_embeddings_unique").on(memoryId, model),
    index("memory_embeddings_vector").using("hnsw", embedding.op("vector_cosine_ops")),
  ],
);

/** Where a memory came from (MEM-8): shown on review cards and in the memory sheet. */
export const MEMORY_SOURCE_KINDS = [
  "conversation",
  "onboarding",
  "owner_entry",
  "correction",
  "document",
  "event",
] as const;

export const memorySources = pgTable(
  "memory_sources",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    memoryId: uuid("memory_id").notNull(),
    kind: text("kind").notNull(),
    /** Deleting the conversation removes its excerpts; the memory itself stays. */
    conversationId: uuid("conversation_id"),
    /** The owner's message the excerpt was taken from; editing or deleting it removes the excerpt. */
    messageId: uuid("message_id"),
    /** Another record the memory came from (a document), without a foreign key across modules. */
    referenceId: uuid("reference_id"),
    /** A short piece of the source text, secrets withheld. */
    excerpt: text("excerpt"),
    createdAt: createdAt(),
  },
  ({ memoryId, userId, conversationId, messageId }) => {
    // Composite keys: a foreign key ignores row-level security, so it also carries the owner.
    const { id: memoryKey, userId: memoryOwner } = memories;
    const { id: conversationKey, userId: conversationOwner } = conversations;
    const { id: messageKey, userId: messageOwner } = conversationMessages;
    return [
      foreignKey({
        name: "memory_sources_memory_fk",
        columns: [memoryId, userId],
        foreignColumns: [memoryKey, memoryOwner],
      }).onDelete("cascade"),
      foreignKey({
        name: "memory_sources_conversation_fk",
        columns: [conversationId, userId],
        foreignColumns: [conversationKey, conversationOwner],
      }).onDelete("cascade"),
      foreignKey({
        name: "memory_sources_message_fk",
        columns: [messageId, userId],
        foreignColumns: [messageKey, messageOwner],
      }).onDelete("cascade"),
      index("memory_sources_memory").on(memoryId),
      index("memory_sources_conversation").on(conversationId),
      index("memory_sources_message").on(messageId),
      index("memory_sources_owner").on(userId),
      check("memory_sources_kind_check", oneOf("kind", MEMORY_SOURCE_KINDS)),
      check("memory_sources_excerpt_length", sql`char_length(excerpt) <= 300`),
    ];
  },
);
