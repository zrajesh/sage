/**
 * Research wording (design 04, section 13). Responsibility: the estimate line shown before a run
 * starts and the text for the step a run is on. Public: estimateLine, stepLabel, currentStepText, isRunning, progressAnnouncement, PLAN_STEPS.
 */
import type { ResearchEstimate, ResearchView } from "@/contracts/research";

function hoursText(minHours: number, maxHours: number): string {
  if (maxHours < 1) return "should finish within an hour";
  const high = maxHours.toLocaleString("en");
  if (minHours < 1) return `may take up to ${high} hours on free limits`;
  const low = minHours.toLocaleString("en");
  return low === high
    ? `may take about ${low} hours on free limits`
    : `may take ${low}–${high} hours on free limits`;
}

/** "About 124,000 tokens · 15 search credits · may take 2–6 hours on free limits". */
export function estimateLine(estimate: ResearchEstimate): string {
  const { tokens, searchCredits, minHours, maxHours } = estimate;
  const credits = `${searchCredits.toLocaleString("en")} search credit${searchCredits === 1 ? "" : "s"}`;
  return `About ${tokens.toLocaleString("en")} tokens · ${credits} · ${hoursText(minHours, maxHours)}`;
}

const STEP_TEXT: Record<string, string> = {
  plan: "Turning the topic into questions",
  search: "Searching for sources",
  read: "Reading sources and taking checked facts",
  cross_check: "Comparing sources",
  synthesize: "Writing the report",
  done: "Report ready",
  failed: "Stopped",
};

export const PLAN_STEPS = ["plan", "search", "read", "cross_check", "synthesize"] as const;

export function stepLabel(step: string): string {
  return STEP_TEXT[step] ?? "Working";
}

/** The current step for a run still going: a finished report is still being filed in Knowledge. */
export function currentStepText({ step }: Pick<ResearchView, "step">): string {
  return step === "done" ? "Saving the report to Knowledge" : stepLabel(step);
}

export function isRunning({ status }: Pick<ResearchView, "status">): boolean {
  return status === "queued" || status === "running" || status === "awaiting_quota";
}

const ENDED_TEXT: Readonly<Record<string, string>> = {
  done: "Research finished",
  failed: "Research stopped",
};

/** What the live region says: the current step while running, then how the run ended
 * (F12). A cancel is announced by its own toast, so it is not said twice. */
export function progressAnnouncement(run: Pick<ResearchView, "status" | "step">): string {
  return isRunning(run) ? currentStepText(run) : (ENDED_TEXT[run.status] ?? "");
}
