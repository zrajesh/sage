/**
 * Research quota and duration estimate (RSH-6, architecture 04 section 4), shared by the research
 * module and automations that run research (ADR-069). Responsibility: say,
 * before a run starts, how many questions and sources a depth means, roughly how many tokens and
 * search credits it uses, and how long it may take when it has to wait for free daily limits.
 * Public: DEPTH_PLANS, estimateResearch(depth, options).
 * The numbers are planning figures to be replaced by measured ones (architecture 04: "Estimate, to
 * be measured"); they only need to be in the right range and stable.
 */
import type { ResearchDepth, ResearchEstimate } from "@/contracts/research";

export type DepthPlan = { questions: number; sourcesPerQuestion: number };

export const DEPTH_PLANS: Readonly<Record<ResearchDepth, DepthPlan>> = {
  quick: { questions: 3, sourcesPerQuestion: 2 },
  standard: { questions: 5, sourcesPerQuestion: 3 },
  deep: { questions: 8, sourcesPerQuestion: 4 },
};

/** Planning figures per call, in tokens (input and output together). */
const TOKENS = { plan: 2_000, extractPerSource: 6_000, crossCheck: 12_000, synthesis: 20_000 };
/** The share of a free daily limit a background run may use: 30% is kept for chat (architecture 04). */
const BACKGROUND_SHARE = 0.7;
const DEFAULT_DAILY_TOKENS = 200_000;
/** Without waiting, a call takes seconds; pacing under per-minute limits stretches a run. */
const MIN_HOURS_PER_100K = 0.5;
const ROUND_TO = 1_000;

function roundHours(hours: number): number {
  return Math.round(hours * 2) / 2;
}

export function estimateResearch(
  depth: ResearchDepth,
  { dailyTokens = DEFAULT_DAILY_TOKENS }: { dailyTokens?: number } = {},
): ResearchEstimate {
  const { questions, sourcesPerQuestion } = DEPTH_PLANS[depth];
  const sources = questions * sourcesPerQuestion;
  const { plan, extractPerSource, crossCheck, synthesis } = TOKENS;
  const raw = plan + sources * extractPerSource + crossCheck + synthesis;
  const tokens = Math.ceil(raw / ROUND_TO) * ROUND_TO;
  const minHours = roundHours((tokens / 100_000) * MIN_HOURS_PER_100K);
  // Each day a run may use only the background share of the limit; past that it waits for the reset.
  const days = Math.max(1, Math.ceil(tokens / (dailyTokens * BACKGROUND_SHARE)));
  const maxHours = roundHours(Math.max(minHours * 4, (days - 1) * 24 + minHours * 4));
  return { depth, questions, sources, tokens, searchCredits: questions, minHours, maxHours };
}
