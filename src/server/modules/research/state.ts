/**
 * The research run's state (ADR-065): the shapes the pipeline passes between steps and the schema
 * the stored checkpoint is validated against when a slice reads it back (data model rule: jsonb only
 * with a schema). Public: researchStateSchema and the types Plan, Source, Fact, Claim, Report,
 * ResearchState.
 */
import * as z from "zod/mini";
import { RESEARCH_DEPTH_VALUES } from "@/contracts/research";

const planSchema = z.object({ objective: z.string(), questions: z.array(z.string()) });
const sourceSchema = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string(),
  accessedAt: z.string(),
  publishedAt: z.optional(z.string()),
});
const factSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  statement: z.string(),
  quote: z.string(),
});
const claimSchema = z.object({ text: z.string(), factIds: z.array(z.string()) });
const reportSchema = z.object({
  objective: z.string(),
  summary: z.string(),
  findings: z.array(claimSchema),
  interpretation: z.array(claimSchema),
  disagreements: z.array(claimSchema),
  gaps: z.array(z.string()),
});

export const RESEARCH_PHASES = [
  "plan",
  "search",
  "read",
  "cross_check",
  "synthesize",
  "done",
  "failed",
] as const;
export const RESEARCH_FAILURES = ["bad_model_output", "no_model", "no_sources"] as const;

export const researchStateSchema = z.object({
  phase: z.enum(RESEARCH_PHASES),
  topic: z.string(),
  depth: z.enum(RESEARCH_DEPTH_VALUES),
  /** Next question to search, or next candidate to read. */
  cursor: z.int().check(z.nonnegative()),
  /** Bad model answers in a row for the current step. */
  badAnswers: z.int().check(z.nonnegative()),
  plan: z.optional(planSchema),
  candidates: z.array(z.object({ url: z.string(), title: z.string() })),
  sources: z.array(sourceSchema),
  facts: z.array(factSchema),
  skipped: z.array(z.object({ url: z.string(), reason: z.enum(["unreachable", "no_facts"]) })),
  disagreements: z.array(claimSchema),
  report: z.optional(reportSchema),
  failure: z.optional(z.enum(RESEARCH_FAILURES)),
});

export type Plan = z.infer<typeof planSchema>;
export type Source = z.infer<typeof sourceSchema>;
export type Fact = z.infer<typeof factSchema>;
export type Claim = z.infer<typeof claimSchema>;
export type Report = z.infer<typeof reportSchema>;
export type ResearchState = z.infer<typeof researchStateSchema>;
export type Candidate = ResearchState["candidates"][number];
