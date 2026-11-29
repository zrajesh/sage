import { describe, expect, it } from "vitest";
import { excerptOf } from "./extraction";

describe("source excerpts", () => {
  it("collapses spacing, withholds secrets and stays short", () => {
    const excerpt = excerptOf(`Call me Sam.\n\npassword: hunter22 ${"word ".repeat(200)}`) ?? "";
    expect(excerpt.startsWith("Call me Sam. [withheld]")).toBe(true);
    expect(excerpt).not.toContain("hunter22");
    expect(excerpt.length).toBeLessThanOrEqual(280);
    expect(excerpt.endsWith("…")).toBe(true);
  });

  it("gives nothing for empty text", () => {
    expect(excerptOf("  \n ")).toBeUndefined();
  });
});
