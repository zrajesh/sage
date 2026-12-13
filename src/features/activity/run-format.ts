/**
 * Run wording for the activity screens. Responsibility: turn stored run fields into the words the
 * owner reads. Public: formatDuration, runTitle, runTrigger, runError.
 */

/** "850 ms", "1.5 s", "2 min 5 s". */
export function formatDuration(ms: number): string {
  if (Math.round(ms) < 1000) return `${Math.round(ms)} ms`;
  if (Math.round(ms / 100) < 600) return `${(Math.round(ms / 100) / 10).toLocaleString()} s`;
  // Whole seconds first, so 119.6 s reads "2 min", never "1 min 60 s".
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return seconds === 0 ? `${minutes} min` : `${minutes} min ${seconds} s`;
}

const SPECIALISTS: Record<string, string> = {
  research: "Research",
  engineering: "Engineering",
  planning: "Planning",
};

type RunKind = { driver: string; profile: string; parentRunId: string | null };

/**
 * Chat replies are streamed runs; anything else is background work (workflows, phase 4). A run with
 * a specialist profile (ADR-085) is named after it, and a sub-run says so.
 */
export function runTitle(run: RunKind): string {
  const { driver, profile, parentRunId } = run;
  if (driver === "stream") return "Chat reply";
  const specialist = SPECIALISTS[profile];
  if (parentRunId !== null) return `${specialist ?? "Background"} sub-run`;
  return specialist === undefined ? "Background work" : `${specialist} work`;
}

/** Who started the run. */
export function runTrigger(run: RunKind & { conversationId: string | null }): string {
  const { driver, conversationId, parentRunId } = run;
  if (driver === "stream") return conversationId === null ? "You" : "You, in chat";
  if (parentRunId !== null) return "Delegated by another run";
  return "Schedule or automation";
}

const ERRORS: Record<string, { category: string; text: string }> = {
  quota_exhausted: {
    category: "Quota",
    text: "The free model quota was used up. Sage waits for it to reset.",
  },
  failed: { category: "Model", text: "The model call failed. Your message is saved." },
  no_route: { category: "Model", text: "No model was available for this request." },
  limit_iterations: { category: "Limit", text: "The run reached its limit of model steps." },
  limit_tool_calls: { category: "Limit", text: "The run reached its limit of tool calls." },
  limit_wall_time: { category: "Limit", text: "The run reached its time limit." },
  limit_plan_revisions: {
    category: "Limit",
    text: "Steps kept failing, so the run stopped after its last allowed change of plan.",
  },
};

/**
 * "rate_limited" is why a run waits for a connected service (ADR-122), not an error: it is shown
 * only while the run waits, and never as an error once the run ended (for example cancelled).
 */
export const SERVICE_WAIT_CODE = "rate_limited";

/** The short note a run list row shows for the run's error code, or null for none. */
export function runCodeNote(run: { status: string; errorCode: string | null }): string | null {
  const { status, errorCode } = run;
  if (errorCode === null) return null;
  if (errorCode === SERVICE_WAIT_CODE) {
    return status === "awaiting_quota" ? "Waiting for a service limit" : null;
  }
  return `${runError(errorCode).category} error`;
}

/** Category and plain explanation of a run's error code; unknown codes are shown as they are. */
export function runError(code: string): { category: string; text: string } {
  return ERRORS[code] ?? { category: "Other", text: code.replaceAll("_", " ") };
}
