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
