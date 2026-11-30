/** Approval contracts shared by the API and the interface. */
import { z } from "zod";

export const approvalItemSchema = z.object({
  id: z.uuid(),
  toolId: z.string(),
  target: z.string(),
  input: z.string(),
  risk: z.enum(["low", "medium", "high"]),
  expiresAt: z.iso.datetime(),
});

export const approvalListSchema = z.object({ items: z.array(approvalItemSchema) });

export const decisionBodySchema = z.object({ decision: z.enum(["approved", "rejected"]) });

export type ApprovalItem = z.infer<typeof approvalItemSchema>;

/** One approval request in the activity history; the target is left out (personal). */
export const approvalHistoryItemSchema = z.object({
  id: z.uuid(),
  runId: z.uuid(),
  toolId: z.string(),
  risk: z.string(),
  status: z.string(),
  createdAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
});

export const approvalHistoryPageSchema = z.object({
  items: z.array(approvalHistoryItemSchema),
  nextCursor: z.string().nullable(),
});

export type ApprovalHistoryItem = z.infer<typeof approvalHistoryItemSchema>;
