import { describe, expect, it } from "vitest";
import { percentOf } from "./quota-ring";

describe("percentOf", () => {
  it("rounds to a whole percentage", () => {
    expect(percentOf(0)).toBe(0);
    expect(percentOf(0.424)).toBe(42);
    expect(percentOf(1)).toBe(100);
  });

  it("never reads 100% before the quota is all gone", () => {
    expect(percentOf(0.996)).toBe(99);
  });
});
