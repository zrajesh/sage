/** Research contracts shared by the API and the interface (RSH-1 to RSH-6, design 04 section 13). */
import { z } from "zod";

export const RESEARCH_DEPTH_VALUES = ["quick", "standard", "deep"] as const;
export type ResearchDepth = (typeof RESEARCH_DEPTH_VALUES)[number];

export const MAX_TOPIC_LENGTH = 500;

export const startResearchSchema = z.object({
  topic: z.string().trim().min(3).max(MAX_TOPIC_LENGTH),
  depth: z.enum(RESEARCH_DEPTH_VALUES).default("standard"),
  collectionId: z.uuid().optional(),
  monitorWeekly: z.boolean().default(false),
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
