/** Memory contracts shared by the API and the interface. */
import { z } from "zod";

export const MEMORY_TYPE_VALUES = [
  "profile",
  "episodic",
  "semantic",
  "project",
  "procedural",
] as const;
export const MAX_MEMORY_LENGTH = 1000;

export const memoryItemSchema = z.object({
  id: z.uuid(),
  content: z.string(),
  memoryType: z.enum(MEMORY_TYPE_VALUES),
  trust: z.enum(["owner_stated", "observed", "inferred", "untrusted"]),
  createdAt: z.iso.datetime(),
});

/** A memory as shown in the explorer, with the fields behind its trust and validity. */
export const memoryDetailSchema = memoryItemSchema.extend({
  sensitivity: z.enum(["public", "personal", "sensitive"]),
  version: z.number().int().positive(),
  validFrom: z.iso.datetime().nullable(),
  validUntil: z.iso.datetime().nullable(),
});

export const MEMORY_SOURCE_KIND_VALUES = [
  "conversation",
  "onboarding",
  "owner_entry",
  "correction",
  "document",
  "event",
] as const;

/** Where a memory came from, with a short excerpt (secrets withheld) when there is one. */
export const memorySourceSchema = z.object({
  id: z.uuid(),
  kind: z.enum(MEMORY_SOURCE_KIND_VALUES),
  excerpt: z.string().nullable(),
  /** Set while the conversation still exists, so the owner can open it. */
  conversationId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
});

export const memoryHistorySchema = z.object({
  item: memoryDetailSchema,
  /** Every source of every version, oldest first. */
  sources: z.array(memorySourceSchema),
  /** Every version, oldest first, including the current one. */
  versions: z.array(
    memoryDetailSchema.extend({
      status: z.enum(["active", "superseded", "expired", "candidate", "rejected"]),
    }),
  ),
});

export const editMemoryBodySchema = z.object({
  content: z.string().trim().min(1).max(MAX_MEMORY_LENGTH),
});

export const memoryListSchema = z.object({ items: z.array(memoryDetailSchema) });

/** Optional validity window of a memory the owner adds (MEM-6); the end must follow the start. */
export const memoryValiditySchema = z
  .object({
    validFrom: z.iso.datetime({ offset: true }).optional(),
    validUntil: z.iso.datetime({ offset: true }).optional(),
  })
  .refine(
    ({ validFrom, validUntil }) =>
      validFrom === undefined ||
      validUntil === undefined ||
      Date.parse(validUntil) > Date.parse(validFrom),
    { error: "The end date must come after the start date.", path: ["validUntil"] },
  );

export const createMemoryBodySchema = z
  .object({
    content: z.string().trim().min(1).max(MAX_MEMORY_LENGTH),
    memoryType: z.enum(MEMORY_TYPE_VALUES).default("semantic"),
  })
  .and(memoryValiditySchema);

/** The answer to adding a memory: a new one, or the existing memory with the same words (MEM-5). */
export const createMemoryResultSchema = z.object({
  id: z.uuid(),
  outcome: z.enum(["created", "duplicate"]),
});
export type CreateMemoryResult = z.infer<typeof createMemoryResultSchema>;

export type MemoryItem = z.infer<typeof memoryItemSchema>;
export type MemoryDetail = z.infer<typeof memoryDetailSchema>;
export type MemoryHistory = z.infer<typeof memoryHistorySchema>;
export type MemorySource = z.infer<typeof memorySourceSchema>;

export const candidateItemSchema = z.object({
  id: z.uuid(),
  content: z.string(),
  memoryType: z.enum(MEMORY_TYPE_VALUES),
  trust: z.enum(["owner_stated", "observed", "inferred", "untrusted"]),
  sensitivity: z.enum(["public", "personal", "sensitive"]),
  /** The memory this one would replace, shown side by side in review. */
  current: z.string().nullable(),
  /** What the candidate was taken from, shown on the review card. */
  source: memorySourceSchema.nullable(),
  createdAt: z.iso.datetime(),
});
export const candidateListSchema = z.object({ items: z.array(candidateItemSchema) });

export const decideCandidateBodySchema = z.object({
  decision: z.enum(["accept", "reject"]),
  content: z.string().trim().min(1).max(MAX_MEMORY_LENGTH).optional(),
});

export type CandidateItem = z.infer<typeof candidateItemSchema>;
