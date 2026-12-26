import { describe, expect, it } from "vitest";
import { isNearBottom, stillFollowing } from "./chat-scroll";

describe("isNearBottom", () => {
  it("follows a reader at or close to the end", () => {
    expect(isNearBottom({ scrollTop: 1200, viewHeight: 800, scrollHeight: 2000 })).toBe(true);
    expect(isNearBottom({ scrollTop: 1104, viewHeight: 800, scrollHeight: 2000 })).toBe(true);
  });

  it("leaves a reader who scrolled up where they are", () => {
    expect(isNearBottom({ scrollTop: 1103, viewHeight: 800, scrollHeight: 2000 })).toBe(false);
    expect(isNearBottom({ scrollTop: 0, viewHeight: 800, scrollHeight: 2000 })).toBe(false);
  });

  it("counts a page shorter than the window as at the end", () => {
    expect(isNearBottom({ scrollTop: 0, viewHeight: 800, scrollHeight: 600 })).toBe(true);
  });
});

describe("stillFollowing", () => {
  it("keeps following a reader who stayed at the last following position or below", () => {
    expect(stillFollowing({ wasFollowing: true, scrollTop: 3000, followTop: 3000 })).toBe(true);
    expect(stillFollowing({ wasFollowing: true, scrollTop: 2904, followTop: 3000 })).toBe(true);
  });

  it("lets go of a reader who scrolled up before the scroll event arrived", () => {
    expect(stillFollowing({ wasFollowing: true, scrollTop: 0, followTop: 3175 })).toBe(false);
    expect(stillFollowing({ wasFollowing: true, scrollTop: 2903, followTop: 3000 })).toBe(false);
  });

  it("never follows a reader who had already left", () => {
    expect(stillFollowing({ wasFollowing: false, scrollTop: 3000, followTop: 3000 })).toBe(false);
  });
});
