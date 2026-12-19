/**
 * Suggestion contracts shared by the API and the interface (PRO-1 to PRO-5, design 04 section 3,
 * ADR-083). Evidence marked `external` came from outside Sage (a mail subject, a web page title) and
 * is shown as text only.
 */
import * as z from "zod/mini";

export const SUGGESTION_KIND_VALUES = [
  "deadline_at_risk",
  "inactive_project",
  "unanswered_mail",
  "topic_changed",
] as const;
export type SuggestionKind = (typeof SUGGESTION_KIND_VALUES)[number];

export const SUGGESTION_STATUS_VALUES = [
  "open",
  "accepted",
  "dismissed",
  "muted",
  "resolved",
] as const;

/** What "Do it" does for each kind (PRO-3): every action stays inside Sage. */
export const SUGGESTION_ACTION_LABELS: Record<SuggestionKind, string> = {
  deadline_at_risk: "Marks the task high priority",
  inactive_project: "Adds a task to choose the project's next step",
  unanswered_mail: "Adds a task to reply; Sage drafts nothing",
  topic_changed: "Adds a task to read the new sources",
};

export const evidenceSchema = z.object({
  label: z.string().check(z.minLength(1), z.maxLength(300)),
  detail: z.string().check(z.maxLength(300)),
  /** The record behind it: a Sage page, or the provider's page for outside records. */
  href: z
    .string()
    .check(
      z.maxLength(2000),
      z.regex(/^(?:\/(?![/\\])|https:\/\/)/u, "A Sage path or an https link"),
    ),
  external: z.boolean(),
});

export const suggestionSchema = z.object({
  id: z.uuid(),
  kind: z.enum(SUGGESTION_KIND_VALUES),
  title: z.string(),
  reason: z.string(),
  evidence: z.array(evidenceSchema).check(z.minLength(1), z.maxLength(5)),
  weight: z.int().check(z.gte(0), z.lte(100)),
  status: z.enum(SUGGESTION_STATUS_VALUES),
  /** What accepting does, in a short sentence. */
  action: z.string(),
  /** The task accepting created or changed, once accepted. */
  taskId: z.nullable(z.uuid()),
  /** Who accepted it: the owner, or Sage under the low-risk autonomy level. */
  actedBy: z.nullable(z.enum(["owner", "sage"])),
  detectedAt: z.iso.datetime(),
});

export const suggestionListSchema = z.object({ items: z.array(suggestionSchema) });

export const suggestionListQuerySchema = z.object({
  status: z._default(z.enum(["open", "muted"]), "open"),
});

/** Accept creates or changes a task; dismiss lasts until the facts change; mute until unmuted. */
export const suggestionDecisionBodySchema = z.object({
  action: z.enum(["accept", "dismiss", "mute", "unmute"]),
});

export const suggestionDecisionResultSchema = z.object({
  status: z.enum(SUGGESTION_STATUS_VALUES),
  taskId: z.nullable(z.uuid()),
});

/** Autonomy levels (PRO-4, design 04 section 21). Sensitive actions always need approval. */
export const AUTONOMY_LEVEL_VALUES = ["suggest_only", "act_low_risk"] as const;
export const autonomySchema = z.object({ autonomy: z.enum(AUTONOMY_LEVEL_VALUES) });

export type Evidence = z.infer<typeof evidenceSchema>;
export type Suggestion = z.infer<typeof suggestionSchema>;
export type SuggestionList = z.infer<typeof suggestionListSchema>;
export type SuggestionDecision = z.infer<typeof suggestionDecisionBodySchema>["action"];
export type SuggestionDecisionResult = z.infer<typeof suggestionDecisionResultSchema>;
export type AutonomyLevel = (typeof AUTONOMY_LEVEL_VALUES)[number];
