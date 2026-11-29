/** Memories: what Sage knows about the owner (data model section 3). */
import { sql } from "drizzle-orm";
import {
  check,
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
    // Becomes a foreign key when projects exist (phase 3).
    projectId: uuid("project_id"),
    supersedesId: uuid("supersedes_id"),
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
  ({ userId, status, memoryType, search }) => [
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
