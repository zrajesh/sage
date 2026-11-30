import { describe, expect, it } from "vitest";
import { SWIPE_DISTANCE, swipeDirection } from "./swipe";

describe("swipeDirection", () => {
  it("names the direction of a long sideways swipe", () => {
    expect(swipeDirection(SWIPE_DISTANCE, 0)).toBe("right");
    expect(swipeDirection(-SWIPE_DISTANCE - 30, 12)).toBe("left");
  });

  it("ignores short swipes and movement that is mostly a scroll", () => {
    expect(swipeDirection(SWIPE_DISTANCE - 1, 0)).toBe("none");
    expect(swipeDirection(-100, 51)).toBe("none");
    expect(swipeDirection(0, 300)).toBe("none");
  });
});
