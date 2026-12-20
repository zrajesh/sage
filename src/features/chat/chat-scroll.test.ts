import { describe, expect, it } from "vitest";
import { isNearBottom } from "./chat-scroll";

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
