/**
 * Briefing contracts shared by the API and the interface (BRF-1 to BRF-4, design 04 section 3,
 * ADR-073). Item titles marked `external` came from outside Sage and are shown as text only.
 */
import * as z from "zod/mini";

export const BRIEFING_KIND_VALUES = ["daily", "weekly"] as const;
export type BriefingKind = (typeof BRIEFING_KIND_VALUES)[number];

export const BRIEFING_SOURCE_VALUES = [
  "calendar",
  "tasks",
  "mail",
  "github",
  "work",
  "projects",
] as const;

export const briefingItemSchema = z.object({
  key: z.string(),
  source: z.enum(BRIEFING_SOURCE_VALUES),
  title: z.string(),
  detail: z.string(),
  href: z.string(),
  external: z.boolean(),
});

export const briefingSectionSchema = z.object({
  id: z.string(),
  title: z.string(),
  items: z.array(briefingItemSchema),
  note: z.nullable(z.string()),
});

export const briefingContentSchema = z.object({
  kind: z.enum(BRIEFING_KIND_VALUES),
  from: z.iso.date(),
  to: z.iso.date(),
  summary: z.string(),
  sections: z.array(briefingSectionSchema),
  focus: z.array(briefingItemSchema),
  unavailable: z.array(
    z.object({
      source: z.enum(BRIEFING_SOURCE_VALUES),
      reason: z.enum(["not_connected", "unavailable"]),
      message: z.string(),
    }),
  ),
});

export const briefingSchema = z.object({
  id: z.uuid(),
  kind: z.enum(BRIEFING_KIND_VALUES),
  generatedAt: z.iso.datetime({ offset: true }),
  content: briefingContentSchema,
});
export type Briefing = z.infer<typeof briefingSchema>;

/** The latest briefing of a kind, or null before the first one (Home's first-day state). */
/**
 * The latest briefing of a kind, and when the next scheduled one is due (an active "Send briefing"
 * automation), so an empty card can say when the first one arrives.
 */
export const latestBriefingSchema = z.object({
  briefing: z.nullable(briefingSchema),
  nextScheduledAt: z.nullable(z.iso.datetime({ offset: true })),
});

export const generateBriefingSchema = z.object({ kind: z.enum(BRIEFING_KIND_VALUES) });
