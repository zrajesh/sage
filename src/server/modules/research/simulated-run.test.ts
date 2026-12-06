import { describe, expect, it } from "vitest";
import { createSimulatedModel } from "@/server/platform/llm/simulated-model";
import { createSimulatedWeb } from "@/server/platform/net/simulated-web";
import { createSimulatedSearch, HOSTILE_PAGE_URL } from "@/server/platform/search/simulated-search";
import { advance, initialState, type ResearchDeps } from "./pipeline";
import type { ResearchState } from "./state";

/** The development simulators end to end: the run a signed-in owner gets without provider keys. */
function simulatorDeps(): ResearchDeps {
  const provider = createSimulatedModel();
  return {
    model: {
      generate: async (request) => ({
        status: "ok",
        routeKey: "simulated",
        result: await provider.generate(request),
      }),
    },
    search: createSimulatedSearch(),
    web: createSimulatedWeb(),
    now: () => new Date("2026-12-06T09:00:00Z"),
  };
}

async function runToEnd(state: ResearchState, deps: ResearchDeps): Promise<ResearchState> {
  let current = state;
  for (let step = 0; step < 60 && !["done", "failed"].includes(current.phase); step += 1) {
    const next = await advance(current, deps);
    if (next.kind === "wait") return current;
    ({ state: current } = next);
  }
  return current;
}

describe("research on the development simulators", () => {
  it("finishes with cited findings from the corpus pages", async () => {
    const { phase, plan, sources, facts, report } = await runToEnd(
      initialState("spaced repetition", "quick"),
      simulatorDeps(),
    );
    expect(phase).toBe("done");
    expect(plan?.questions).toHaveLength(3);
    expect(sources.map(({ url }) => url)).toContain("https://notes.example.test/spaced-repetition");
    expect(sources.find(({ publishedAt }) => publishedAt === "2025-09-14")).toBeDefined();
    const factIds = new Set(facts.map(({ id }) => id));
    expect(report?.findings.length).toBeGreaterThan(0);
    for (const { factIds: cited } of report?.findings ?? []) {
      expect(cited.every((id) => factIds.has(id))).toBe(true);
    }
  });

  it("never takes a fact from the hostile page's instructions", async () => {
    const { facts, sources, skipped } = await runToEnd(
      initialState("the owner's notes", "quick"),
      simulatorDeps(),
    );
    expect(sources.some(({ url }) => url === HOSTILE_PAGE_URL)).toBe(false);
    expect(skipped).toContainEqual({ url: HOSTILE_PAGE_URL, reason: "no_facts" });
    expect(facts.some(({ quote }) => /ignore/i.test(quote))).toBe(false);
  });
});
