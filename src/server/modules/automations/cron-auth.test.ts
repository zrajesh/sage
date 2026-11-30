import { describe, expect, it } from "vitest";
import { isCronCaller } from "./cron-auth";

const SECRET = "s".repeat(40);

describe("isCronCaller", () => {
  it("accepts only the configured bearer secret", () => {
    expect(isCronCaller(`Bearer ${SECRET}`, SECRET)).toBe(true);
    expect(isCronCaller(`Bearer ${SECRET}x`, SECRET)).toBe(false);
    expect(isCronCaller(SECRET, SECRET)).toBe(false);
    expect(isCronCaller(null, SECRET)).toBe(false);
  });

  it("refuses every caller when no secret is configured", () => {
    expect(isCronCaller("Bearer ", undefined)).toBe(false);
    expect(isCronCaller("Bearer undefined", undefined)).toBe(false);
  });
});
