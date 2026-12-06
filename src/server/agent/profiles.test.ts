import { describe, expect, it } from "vitest";
import type { ToolDefinition } from "@/server/platform/llm/types";
import {
  decideDelegation,
  DELEGATION_MIN_TOKENS,
  PROFILES,
  profileTools,
  type Remaining,
} from "./profiles";
import { BACKGROUND_LIMITS } from "./types";

const tool = (name: string): ToolDefinition => ({ name, description: name, parameters: {} });

const OFFERED = [
  "github.read_file",
  "github.list_issues",
  "github.create_issue",
  "github.merge_pull_request",
  "gmail.send",
  "gmail.search",
  "calendar.list_events",
  "calendar.create_event",
  "tasks.list",
  "tasks.listing_hack",
  "research.search",
].map(tool);

const names = (tools: ToolDefinition[]) => tools.map(({ name }) => name);

const PLENTY: Remaining = { iterations: 40, toolCalls: 80, wallTimeMs: 6 * 60 * 60 * 1000 };

const base = {
  priority: "background" as const,
  depth: 0,
  parentProfile: "general" as const,
  profile: "engineering" as const,
  reason: { kind: "measured_benefit" as const, estimatedTokens: DELEGATION_MIN_TOKENS },
  remaining: PLENTY,
};

describe("profileTools", () => {
  it("offers the general profile everything it was given", () => {
    expect(names(profileTools("general", OFFERED))).toEqual(names(OFFERED));
  });

  it("gives each specialist only its own reads, never a write", () => {
    expect(names(profileTools("engineering", OFFERED))).toEqual([
      "github.read_file",
      "github.list_issues",
    ]);
    expect(names(profileTools("planning", OFFERED))).toEqual([
      "calendar.list_events",
      "tasks.list",
    ]);
    expect(names(profileTools("research", OFFERED))).toEqual(["research.search"]);
  });

  it("matches exact ids exactly, so a longer name with the same start is not offered", () => {
    expect(names(profileTools("planning", OFFERED))).not.toContain("tasks.listing_hack");
  });
});

describe("decideDelegation", () => {
  it("allows one specialist sub-run of a background run with a measured benefit", () => {
    expect(decideDelegation(base)).toEqual({
      allowed: true,
      profile: "engineering",
      limits: PROFILES.engineering.limits,
    });
  });

  it("never delegates from a chat or from a sub-run (depth limit 1)", () => {
    expect(decideDelegation({ ...base, priority: "interactive" })).toEqual({
      allowed: false,
      reason: "chat",
    });
    expect(decideDelegation({ ...base, depth: 1 })).toEqual({ allowed: false, reason: "depth" });
  });

  it("refuses a split that saves too little, or an isolation reason with nothing in it", () => {
    const small = { kind: "measured_benefit" as const, estimatedTokens: DELEGATION_MIN_TOKENS - 1 };
    expect(decideDelegation({ ...base, reason: small })).toMatchObject({ reason: "no_benefit" });
    const empty = { kind: "isolation" as const, detail: "  " };
    expect(decideDelegation({ ...base, reason: empty })).toMatchObject({ reason: "no_benefit" });
    const hostile = { kind: "isolation" as const, detail: "Reads an outside issue thread" };
    expect(decideDelegation({ ...base, reason: hostile })).toMatchObject({ allowed: true });
  });

  it("does not hand work to the same profile", () => {
    expect(decideDelegation({ ...base, parentProfile: "engineering" })).toEqual({
      allowed: false,
      reason: "same_profile",
    });
  });

  it("never gives a sub-run more than its parent has left, keeping a step for the summary", () => {
    const decision = decideDelegation({
      ...base,
      remaining: { iterations: 5, toolCalls: 3, wallTimeMs: 60_000 },
    });
    expect(decision).toEqual({
      allowed: true,
      profile: "engineering",
      limits: {
        ...PROFILES.engineering.limits,
        maxIterations: 4,
        maxToolCalls: 3,
        wallTimeMs: 60_000,
      },
    });
    expect(decideDelegation({ ...base, remaining: { ...PLENTY, iterations: 1 } })).toMatchObject({
      reason: "no_budget",
    });
  });

  it("gives specialists smaller limits than a general background run", () => {
    const { maxIterations, maxToolCalls } = BACKGROUND_LIMITS;
    for (const id of ["research", "engineering", "planning"] as const) {
      const { maxIterations: iterations, maxToolCalls: calls } = PROFILES[id].limits;
      expect(iterations).toBeLessThan(maxIterations);
      expect(calls).toBeLessThan(maxToolCalls);
    }
  });
});
