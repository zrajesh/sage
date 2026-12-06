import { describe, expect, it } from "vitest";
import { namesProduct } from "./names";

describe("namesProduct", () => {
  it("tells similar names apart and finds a name inside a longer listing name", () => {
    expect(namesProduct("Aurel  quiet buds 2", "Aurel Quiet Buds 2")).toBe(2);
    expect(namesProduct("Aurel Quiet Buds 2", "Aurel Quiet Buds Max")).toBe(0);
    expect(namesProduct("Aurel Quiet Buds", "Aurel Quiet Buds 2 (Black)")).toBe(1);
    expect(namesProduct("Corvo Pods ANC", "Corvo Pods ANC, CRV-ANC5")).toBe(1);
    expect(namesProduct("Kindle", "Kindle")).toBe(2);
    // One word is too vague to place inside a longer name.
    expect(namesProduct("Lumen", "Lumen Air Pro")).toBe(0);
  });
});
