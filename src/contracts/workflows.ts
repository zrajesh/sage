/**
 * Background work contracts (WF-3, WF-6; architecture 07 section 4). The dead-letter list holds work
 * whose retries ran out or that failed for good; the owner can queue an item again.
 */
import { z } from "zod";

export const WORKFLOW_KIND_LABELS = { memory_extraction: "Memory extraction" } as const;

export const deadLetterSchema = z.object({
  id: z.uuid(),
  kind: z.enum(["memory_extraction"]),
  status: z.literal("dead"),
  attempts: z.number().int().nonnegative(),
  /** A stable code such as `retries_exhausted`; never a message. */
  errorCode: z.string().nullable(),
  createdAt: z.iso.datetime(),
  failedAt: z.iso.datetime(),
});
export type DeadLetter = z.infer<typeof deadLetterSchema>;

export const deadLetterListSchema = z.object({ items: z.array(deadLetterSchema) });
export type DeadLetterList = z.infer<typeof deadLetterListSchema>;
