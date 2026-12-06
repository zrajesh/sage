/**
 * Capability profiles and delegation (ADV-1, ADV-2; architecture 04 section 5; ADR-085).
 * Responsibility: each profile names the tools it may be offered and its own limits, and a run may
 * hand part of its work to one sub-run only when that is measured to help or needed for isolation,
 * never from a chat and never from a sub-run (depth limit 1). A sub-run never gets more than its
 * parent has left. Pure. Public: PROFILES, profileTools, decideDelegation, DELEGATION_MIN_TOKENS,
 * type ProfileId, type Profile, type DelegationReason, type DelegationDecision.
 */
import type { ToolDefinition } from "@/server/platform/llm/types";
import { BACKGROUND_LIMITS, type AgentLimits } from "./types";

export const PROFILE_IDS = ["general", "research", "engineering", "planning"] as const;
export type ProfileId = (typeof PROFILE_IDS)[number];

export type Profile = {
  id: ProfileId;
  /** Tool ids this profile may be offered: an exact id, or a prefix ending in "." or "_". */
  tools: readonly string[] | "all";
  limits: AgentLimits;
};

const HOUR_MS = 60 * 60 * 1000;

/** Specialist limits: a narrower job than a general background run, so a smaller budget. */
function specialist(scale: number, wallTimeMs: number): AgentLimits {
  const { maxIterations, maxToolCalls, maxIdenticalCalls } = BACKGROUND_LIMITS;
  return {
    maxIterations: Math.round(maxIterations * scale),
    maxToolCalls: Math.round(maxToolCalls * scale),
    ...{ wallTimeMs, maxIdenticalCalls },
  };
}

function holds(reason: DelegationReason): boolean {
  if (reason.kind === "isolation") {
    const { detail } = reason;
    return detail.trim().length > 0;
  }
  const { estimatedTokens } = reason;
  return estimatedTokens >= DELEGATION_MIN_TOKENS;
}

export const PROFILES: Readonly<Record<ProfileId, Profile>> = {
  general: { id: "general", tools: "all", limits: BACKGROUND_LIMITS },
  // Reads only: specialists gather and analyse; any write stays with the run the owner started.
  research: {
    id: "research",
    tools: ["research.", "knowledge.", "search."],
    limits: specialist(0.6, HOUR_MS),
  },
  engineering: {
    id: "engineering",
    tools: [
      ...["github.list_", "github.read_file", "engineering."],
      ...["knowledge.search", "knowledge.read"],
    ],
    limits: specialist(0.6, HOUR_MS),
  },
  planning: {
    id: "planning",
    tools: [
      ...["tasks.list", "tasks.read", "projects.list", "projects.read"],
      ...["calendar.list_events", "calendar.upcoming", "calendar.find_conflicts"],
    ],
    limits: specialist(0.3, HOUR_MS / 2),
  },
};

function allows(pattern: string, toolId: string): boolean {
  const isPrefix = pattern.endsWith(".") || pattern.endsWith("_");
  return isPrefix ? toolId.startsWith(pattern) : toolId === pattern;
}

/** The offered tools this profile may use, in the order given. */
export function profileTools(profileId: ProfileId, offered: readonly ToolDefinition[]) {
  const { tools } = PROFILES[profileId];
  if (tools === "all") return [...offered];
  return offered.filter(({ name }) => tools.some((pattern) => allows(pattern, name)));
}

/**
 * Least tool output a sub-run must be expected to keep out of the parent's context for the split
 * to pay for its own instructions and summary (ADV-2 "measured benefit").
 */
export const DELEGATION_MIN_TOKENS = 8000;

export type DelegationReason =
  /** Untrusted or sensitive material the parent should only see as a checked summary. */
  | { kind: "isolation"; detail: string }
  /** The estimate of tool output, in tokens, the sub-run reads instead of the parent. */
  | { kind: "measured_benefit"; estimatedTokens: number };

export type DelegationDecision =
  | { allowed: true; profile: ProfileId; limits: AgentLimits }
  | {
      allowed: false;
      reason: "chat" | "depth" | "no_benefit" | "same_profile" | "no_budget";
    };

/** What the parent run has left of its own limits. */
export type Remaining = { iterations: number; toolCalls: number; wallTimeMs: number };

/**
 * Whether a run at `depth` (0 for a run the owner started) may start a sub-run with `profile`.
 * Allowed only for background runs at depth 0, for a different specialist profile, with a reason
 * that holds, and with budget left; the sub-run's limits are the profile's, cut to what remains.
 */
export function decideDelegation(input: {
  priority: "interactive" | "background";
  depth: number;
  parentProfile: ProfileId;
  profile: Exclude<ProfileId, "general">;
  reason: DelegationReason;
  remaining: Remaining;
}): DelegationDecision {
  const { priority, depth, parentProfile, profile, reason, remaining } = input;
  if (priority === "interactive") return { allowed: false, reason: "chat" };
  if (depth >= 1) return { allowed: false, reason: "depth" };
  if (profile === parentProfile) return { allowed: false, reason: "same_profile" };
  if (!holds(reason)) return { allowed: false, reason: "no_benefit" };
  const { limits } = PROFILES[profile];
  const { maxIterations: ownIterations, maxToolCalls: ownCalls, wallTimeMs: ownTime } = limits;
  const { iterations, toolCalls, wallTimeMs } = remaining;
  // The parent needs one more step to read the sub-run's summary.
  const maxIterations = Math.min(ownIterations, iterations - 1);
  const maxToolCalls = Math.min(ownCalls, toolCalls);
  const wallTime = Math.min(ownTime, wallTimeMs);
  if (maxIterations < 1 || maxToolCalls < 1 || wallTime <= 0) {
    return { allowed: false, reason: "no_budget" };
  }
  return {
    ...{ allowed: true, profile },
    limits: { ...limits, maxIterations, maxToolCalls, wallTimeMs: wallTime },
  };
}
