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

export const memoryListSchema = z.object({ items: z.array(memoryItemSchema) });

export const createMemoryBodySchema = z.object({
  content: z.string().trim().min(1).max(MAX_MEMORY_LENGTH),
  memoryType: z.enum(MEMORY_TYPE_VALUES).default("semantic"),
});

export type MemoryItem = z.infer<typeof memoryItemSchema>;

export const candidateItemSchema = z.object({
  id: z.uuid(),
  content: z.string(),
  memoryType: z.enum(MEMORY_TYPE_VALUES),
  trust: z.enum(["owner_stated", "observed", "inferred", "untrusted"]),
  sensitivity: z.enum(["public", "personal", "sensitive"]),
  /** The memory this one would replace, shown side by side in review. */
  current: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export const candidateListSchema = z.object({ items: z.array(candidateItemSchema) });

export const decideCandidateBodySchema = z.object({
  decision: z.enum(["accept", "reject"]),
  content: z.string().trim().min(1).max(MAX_MEMORY_LENGTH).optional(),
});

export type CandidateItem = z.infer<typeof candidateItemSchema>;
