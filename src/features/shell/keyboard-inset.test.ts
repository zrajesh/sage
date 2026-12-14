import { describe, expect, it } from "vitest";
import { KEYBOARD_MIN_PX, keyboardInset } from "./keyboard-inset";

describe("keyboardInset", () => {
  it("is the height the keyboard covers at the bottom of the window", () => {
    expect(keyboardInset(915, { height: 560, offsetTop: 0 })).toBe(355);
  });

  it("leaves out the part scrolled off the top of the visual viewport", () => {
    expect(keyboardInset(915, { height: 560, offsetTop: 100 })).toBe(255);
  });

  it("is 0 with no keyboard, and for browser bars that show or hide", () => {
    expect(keyboardInset(915, { height: 915, offsetTop: 0 })).toBe(0);
    expect(keyboardInset(915, { height: 915 - (KEYBOARD_MIN_PX - 1), offsetTop: 0 })).toBe(0);
  });
});
