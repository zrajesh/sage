/**
 * Suggestion contracts shared by the API and the interface (PRO-1 to PRO-5, design 04 section 3,
 * ADR-083). Evidence marked `external` came from outside Sage (a mail subject, a web page title) and
 * is shown as text only.
 */
import { z } from "zod";

export const SUGGESTION_KIND_VALUES = [
  "deadline_at_risk",
  "inactive_project",
  "unanswered_mail",
  "topic_changed",
] as const;
export type SuggestionKind = (typeof SUGGESTION_KIND_VALUES)[number];

export const SUGGESTION_STATUS_VALUES = ["open", "accepted", "dismissed", "resolved"] as const;

export const evidenceSchema = z.object({
  label: z.string().min(1).max(300),
  detail: z.string().max(300),
  /** The record behind it: a Sage page, or the provider's page for outside records. */
  href: z.string().max(2000),
  external: z.boolean(),
});

export const suggestionSchema = z.object({
  id: z.uuid(),
  kind: z.enum(SUGGESTION_KIND_VALUES),
  title: z.string(),
  reason: z.string(),
  evidence: z.array(evidenceSchema).min(1).max(5),
  weight: z.number().int().min(0).max(100),
  status: z.enum(SUGGESTION_STATUS_VALUES),
  detectedAt: z.iso.datetime(),
});

export const suggestionListSchema = z.object({ items: z.array(suggestionSchema) });

export type Evidence = z.infer<typeof evidenceSchema>;
export type Suggestion = z.infer<typeof suggestionSchema>;
export type SuggestionList = z.infer<typeof suggestionListSchema>;
