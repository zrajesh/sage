/**
 * Plan revision after failed steps (ADV-5, ADR-090). Responsibility: when a tool call fails, leave
 * the rest of the calls the model planned with it unrun, tell the model to revise its plan instead
 * of retrying blindly, and withdraw the tools once the run's revisions are used up so the run ends
 * with an honest report of what was done and what was not.
 * Public: NOT_RUN, isFailedStatus, revisionNote, reviseAfterFailure, isOutOfRevisions.
 */
import type { AgentLimits, RunState } from "./types";

/** The status of a call that was planned together with a failed one and was therefore not run. */
export const NOT_RUN = "not_run_after_failure";

/** Tool and loop statuses that mean the step did not do what the plan expected. */
const FAILED_STATUSES = new Set([
  "unknown_tool",
  "invalid_input",
  "denied",
  "refused",
  "failed",
  "outcome_unknown",
  "rate_limited",
  "tool_not_offered",
  "repeated_call_blocked",
]);

export function isFailedStatus(status: string): boolean {
  return FAILED_STATUSES.has(status);
}

/** True once more steps have failed than the run may revise its plan for. */
export function isOutOfRevisions(state: RunState, limits: AgentLimits): boolean {
  return state.revisions.length > limits.maxPlanRevisions;
}

/**
 * The instruction added to a failed call's result. `used` counts this failure, so the last allowed
 * revision says none are left after it, and the one after that withdraws the tools.
 */
export function revisionNote(used: number, limits: AgentLimits): string {
  const left = limits.maxPlanRevisions - used;
  if (left < 0) {
    return (
      "This step failed and no plan revisions are left. Do not call more tools. Answer the owner " +
      "now: what was done (from tool results only), what failed, and what is unfinished."
    );
  }
  return (
    "This step failed. Calls planned after it in the same step were not run. Revise the plan: " +
    "take another way that does not repeat the failed call, or tell the owner what cannot be done. " +
    `Revisions left after this one: ${left}.`
  );
}

/**
 * Records the failure of the head call, whose result is already the last message in `state`, and
 * answers every call planned after it in the same step as not run, so the model revises from the
 * failure instead of acting on a plan that assumed it succeeded.
 */
export function reviseAfterFailure(
  state: RunState,
  failed: { toolId: string; status: string },
): RunState {
  const { pending, messages, summaries, revisions, iteration } = state;
  const { toolId, status } = failed;
  const notRun = pending.map(({ name }) => name);
  return {
    ...state,
    pending: [],
    messages: [
      ...messages,
      ...pending.map(({ id }) => ({
        role: "tool" as const,
        toolCallId: id,
        content: JSON.stringify({ error: NOT_RUN }),
      })),
    ],
    summaries: [...summaries, ...pending.map(({ name }) => ({ toolId: name, status: NOT_RUN }))],
    revisions: [...revisions, { iteration, toolId, status, notRun }],
  };
}
