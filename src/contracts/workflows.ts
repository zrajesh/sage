/**
 * Background work contracts (WF-3, WF-6; architecture 07 section 4). The dead-letter list holds work
 * whose retries ran out or that failed for good; the owner can queue an item again.
 */
import * as z from "zod/mini";

/** Every kind of background work, with the name the owner sees; any of them can stop for good. */
export const WORKFLOW_KIND_LABELS = {
  memory_extraction: "Memory extraction",
  document_indexing: "Document indexing",
  automation_run: "Automation run",
  notification_delivery: "Notification delivery",
  agent_run: "Background agent run",
  research_run: "Research run",
  briefing: "Briefing",
  shopping_run: "Shopping research run",
  price_check: "Price check",
  suggestion_scan: "Suggestion scan",
  evaluation_run: "Smoke evaluation",
  conversation_summary: "Chat summary",
} as const;

const WORKFLOW_KINDS = [
  "memory_extraction",
  "document_indexing",
  "automation_run",
  "notification_delivery",
  "agent_run",
  "research_run",
  "briefing",
  "shopping_run",
  "price_check",
  "suggestion_scan",
  "evaluation_run",
  "conversation_summary",
] as const satisfies readonly (keyof typeof WORKFLOW_KIND_LABELS)[];

export const deadLetterSchema = z.object({
  id: z.uuid(),
  kind: z.enum(WORKFLOW_KINDS),
  status: z.literal("dead"),
  attempts: z.int().check(z.nonnegative()),
  /** A stable code such as `retries_exhausted`; never a message. */
  errorCode: z.nullable(z.string()),
  createdAt: z.iso.datetime(),
  failedAt: z.iso.datetime(),
});
export type DeadLetter = z.infer<typeof deadLetterSchema>;

export const deadLetterListSchema = z.object({ items: z.array(deadLetterSchema) });
export type DeadLetterList = z.infer<typeof deadLetterListSchema>;
