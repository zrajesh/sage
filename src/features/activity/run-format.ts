/**
 * Run wording for the activity screens. Responsibility: turn stored run fields into the words the
 * owner reads. Public: formatDuration, runTitle, runTrigger, runError.
 */

/** "850 ms", "1.5 s", "2 min 5 s". */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(Math.round(ms / 100) / 10).toLocaleString()} s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return seconds === 0 ? `${minutes} min` : `${minutes} min ${seconds} s`;
}

/** Chat replies are streamed runs; anything else is background work (workflows, phase 4). */
export function runTitle(driver: string): string {
  return driver === "stream" ? "Chat reply" : "Background work";
}

export function runTrigger(input: { driver: string; conversationId: string | null }): string {
  const { driver, conversationId } = input;
  if (driver === "stream") return conversationId === null ? "You" : "You, in chat";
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
};

/** Category and plain explanation of a run's error code; unknown codes are shown as they are. */
export function runError(code: string): { category: string; text: string } {
  return ERRORS[code] ?? { category: "Other", text: code.replaceAll("_", " ") };
}
