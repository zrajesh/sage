import { describe, expect, it } from "vitest";
import { formatElapsed } from "./elapsed";

describe("formatElapsed", () => {
  it("counts whole seconds, minutes and hours", () => {
    expect(formatElapsed(0)).toBe("0 s");
    expect(formatElapsed(45_900)).toBe("45 s");
    expect(formatElapsed(60_000)).toBe("1 min");
    expect(formatElapsed(125_400)).toBe("2 min 5 s");
    expect(formatElapsed(3_599_999)).toBe("59 min 59 s");
    expect(formatElapsed(3_600_000)).toBe("1 h");
    expect(formatElapsed(3_780_000)).toBe("1 h 3 min");
  });

  it("reads a start in the future (device clock behind) as zero", () => {
    expect(formatElapsed(-5000)).toBe("0 s");
  });
});
