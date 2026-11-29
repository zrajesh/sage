import { describe, expect, it } from "vitest";
import { fuseRanks, weightScore } from "./retrieval";

describe("reciprocal rank fusion", () => {
  it("lifts an item that both searches found above one that only one found", () => {
    const scores = fuseRanks([
      ["a", "b", "c"],
      ["c", "d"],
    ]);
    const order = [...scores.entries()].sort((x, y) => y[1] - x[1]).map(([id]) => id);
    expect(order.slice(0, 2).sort()).toEqual(["a", "c"]);
    expect(order.at(-1)).toBe("d");
  });

  it("returns nothing for no lists", () => {
    expect(fuseRanks([]).size).toBe(0);
  });
});

describe("trust and recency weighting", () => {
  const now = new Date("2026-06-01T00:00:00Z");
  const fresh = new Date("2026-06-01T00:00:00Z");
  const old = new Date("2024-06-01T00:00:00Z");

  it("ranks owner words above inferred ones and newer above older", () => {
    const stated = weightScore({ score: 1, trust: "owner_stated", updatedAt: fresh, now });
    const inferred = weightScore({ score: 1, trust: "inferred", updatedAt: fresh, now });
    const stale = weightScore({ score: 1, trust: "owner_stated", updatedAt: old, now });
    expect(stated).toBeGreaterThan(inferred);
    expect(stated).toBeGreaterThan(stale);
    expect(stale).toBeGreaterThan(0.6);
  });

  it("gives untrusted content no weight at all", () => {
    expect(weightScore({ score: 1, trust: "untrusted", updatedAt: fresh, now })).toBe(0);
  });
});
