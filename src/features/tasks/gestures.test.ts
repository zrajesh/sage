import { describe, expect, it } from "vitest";
import { SWIPE_DISTANCE, isLongPressCancelled, swipeOutcome } from "./gestures";

describe("swipeOutcome", () => {
  it("completes on a long swipe right and opens actions on a long swipe left", () => {
    expect(swipeOutcome(SWIPE_DISTANCE, 0)).toBe("complete");
    expect(swipeOutcome(-SWIPE_DISTANCE - 20, 10)).toBe("more");
  });

  it("ignores short swipes", () => {
    expect(swipeOutcome(SWIPE_DISTANCE - 1, 0)).toBe("none");
    expect(swipeOutcome(-(SWIPE_DISTANCE - 1), 0)).toBe("none");
  });

  it("ignores diagonal movement that is mostly a scroll", () => {
    expect(swipeOutcome(100, 60)).toBe("none");
    expect(swipeOutcome(-100, -51)).toBe("none");
    expect(swipeOutcome(100, 50)).toBe("complete");
  });
});

describe("isLongPressCancelled", () => {
  it("keeps a press that stays within 10 px and cancels one that moves further", () => {
    expect(isLongPressCancelled(6, 8)).toBe(false);
    expect(isLongPressCancelled(8, 8)).toBe(true);
  });
});
