import { describe, expect, it } from "vitest";
import { PULL_MAX, PULL_THRESHOLD, pullProgress } from "./pull-to-refresh";

describe("pullProgress", () => {
  it("ignores upward movement", () => {
    expect(pullProgress(-40)).toEqual({ height: 0, isReady: false });
  });

  it("damps the pull to half the finger distance and is ready at the threshold", () => {
    expect(pullProgress(PULL_THRESHOLD * 2 - 2)).toEqual({
      height: PULL_THRESHOLD - 1,
      isReady: false,
    });
    expect(pullProgress(PULL_THRESHOLD * 2).isReady).toBe(true);
  });

  it("stops growing at the maximum height", () => {
    expect(pullProgress(1000)).toEqual({ height: PULL_MAX, isReady: true });
  });
});
