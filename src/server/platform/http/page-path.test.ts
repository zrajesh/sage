import { describe, expect, it } from "vitest";
import { safeReturnPath } from "./page-path";

describe("safeReturnPath", () => {
  it("keeps same-site paths with their query", () => {
    expect(safeReturnPath("/chat/abc?tab=2")).toBe("/chat/abc?tab=2");
    expect(safeReturnPath("/")).toBe("/");
  });

  it("refuses anything that could leave the site or is malformed", () => {
    for (const value of [
      null,
      undefined,
      "",
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "javascript:alert(1)",
      "/a\\b",
      "/line\nbreak",
      `/${"a".repeat(600)}`,
    ]) {
      expect(safeReturnPath(value)).toBe("/");
    }
  });
});
