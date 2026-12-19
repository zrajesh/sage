/** Approval contracts shared by the API and the interface. */
import { z } from "zod";

/** Who asked for the action (TOOL-4): a chat, or a background run; href opens it. */
export const approvalRequesterSchema = z.object({
  kind: z.enum(["chat", "run"]),
  label: z.string(),
  href: z.string().startsWith("/"),
});

export const approvalItemSchema = z.object({
  id: z.uuid(),
  toolId: z.string(),
  /** The action in plain words, with its target (TOOL-4); never the tool ID. */
  action: z.string(),
  requester: approvalRequesterSchema,
  target: z.string(),
  input: z.string(),
  risk: z.enum(["low", "medium", "high"]),
  expiresAt: z.iso.datetime(),
  /** The untrusted content the run had read before it asked, in words (security 4). */
  untrustedSources: z.array(z.string()).max(20),
  /** Of those, the ones screening flagged as a likely injection (ADR-142); a signal only. */
  flaggedSources: z.array(z.string()).max(20),
});

export const approvalListSchema = z.object({ items: z.array(approvalItemSchema) });

export const decisionBodySchema = z.object({ decision: z.enum(["approved", "rejected"]) });

export type ApprovalItem = z.infer<typeof approvalItemSchema>;
export type ApprovalRequester = z.infer<typeof approvalRequesterSchema>;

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
