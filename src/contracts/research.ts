/** Research contracts shared by the API and the interface (RSH-1 to RSH-6, design 04 section 13). */
import { z } from "zod";

export const RESEARCH_DEPTH_VALUES = ["quick", "standard", "deep"] as const;
export type ResearchDepth = (typeof RESEARCH_DEPTH_VALUES)[number];

export const MAX_TOPIC_LENGTH = 500;

export const startResearchSchema = z.object({
  topic: z.string().trim().min(3).max(MAX_TOPIC_LENGTH),
  depth: z.enum(RESEARCH_DEPTH_VALUES).default("standard"),
  monitorWeekly: z.boolean().default(false),
  /** The Knowledge collection for the report; without one it goes to "Research reports". */
  collectionId: z.uuid().optional(),
});
export type StartResearchInput = z.infer<typeof startResearchSchema>;

/** Shown before starting (RSH-6): "About 120,000 tokens · may take 2–6 hours on free limits". */
export const researchEstimateSchema = z.object({
  depth: z.enum(RESEARCH_DEPTH_VALUES),
  questions: z.number().int().positive(),
  sources: z.number().int().positive(),
  tokens: z.number().int().positive(),
  searchCredits: z.number().int().positive(),
  minHours: z.number().nonnegative(),
  maxHours: z.number().nonnegative(),
});
export type ResearchEstimate = z.infer<typeof researchEstimateSchema>;

export const RESEARCH_STATUS_VALUES = [
  "queued",
  "running",
  "awaiting_quota",
  "done",
  "failed",
  "cancelled",
] as const;

const claimSchema = z.object({ text: z.string(), factIds: z.array(z.string()) });

/** A research run as the interface shows it: progress while it runs, the report when done. */
export const researchViewSchema = z.object({
  id: z.uuid(),
  topic: z.string(),
  depth: z.enum(RESEARCH_DEPTH_VALUES),
  status: z.enum(RESEARCH_STATUS_VALUES),
  /** The step in progress: plan, search, read, cross_check, synthesize, done or failed. */
  step: z.string(),
  questions: z.array(z.string()),
  sourcesFound: z.number().int().nonnegative(),
  estimatedTokens: z.number().int().positive(),
  resumeAt: z.iso.datetime().nullable(),
  failureCode: z.string().nullable(),
  documentId: z.uuid().nullable(),
  monitorWeekly: z.boolean(),
  createdAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  report: z
    .object({
      objective: z.string(),
      summary: z.string(),
      findings: z.array(claimSchema),
      interpretation: z.array(claimSchema),
      disagreements: z.array(claimSchema),
      gaps: z.array(z.string()),
      facts: z.array(
        z.object({
          id: z.string(),
          sourceId: z.string(),
          statement: z.string(),
          quote: z.string(),
        }),
      ),
      sources: z.array(
        z.object({
          id: z.string(),
          url: z.string(),
          title: z.string(),
          accessedAt: z.string(),
          publishedAt: z.string().optional(),
        }),
      ),
      skipped: z.array(z.object({ url: z.string(), reason: z.string() })),
    })
    .nullable(),
});
export type ResearchView = z.infer<typeof researchViewSchema>;

/** A run in the list: the view without its report (B6); open one run for the report. */
export const researchSummarySchema = researchViewSchema.omit({ report: true });
export type ResearchSummary = z.infer<typeof researchSummarySchema>;

export const researchPageSchema = z.object({
  items: z.array(researchSummarySchema),
  nextCursor: z.string().nullable(),
});
