"use client";
/**
 * On-screen keyboard (design 06, section 4: composer and forms stay above the keyboard; ADR-128).
 * Responsibility: tell the page how much of the window the on-screen keyboard covers. Browsers that
 * only shrink the visual viewport (iOS Safari) leave bottom-docked parts behind the keyboard; the
 * root gets `--keyboard-inset` (px) and `data-keyboard="open"`, which the `keyboard:` variant reads.
 * Public: keyboardInset, useKeyboardInset, KEYBOARD_MIN_PX.
 */
import { useEffect } from "react";

/** Smaller covered heights are browser bars showing or hiding, not a keyboard. */
export const KEYBOARD_MIN_PX = 120;

/** Pixels of the window's bottom hidden by the keyboard, or 0 when none is open. */
export function keyboardInset(
  windowHeight: number,
  viewport: { height: number; offsetTop: number },
): number {
  const { height, offsetTop } = viewport;
  const covered = Math.round(windowHeight - height - offsetTop);
  return covered >= KEYBOARD_MIN_PX ? covered : 0;
}

export function useKeyboardInset() {
  useEffect(() => {
    const { visualViewport } = window;
    if (visualViewport === null) return undefined;
    const { style, dataset } = document.documentElement;
    const update = () => {
      const inset = keyboardInset(window.innerHeight, visualViewport);
      style.setProperty("--keyboard-inset", `${String(inset)}px`);
      if (inset > 0) dataset.keyboard = "open";
      else delete dataset.keyboard;
    };
    update();
    visualViewport.addEventListener("resize", update);
    visualViewport.addEventListener("scroll", update);
    return () => {
      visualViewport.removeEventListener("resize", update);
      visualViewport.removeEventListener("scroll", update);
      style.removeProperty("--keyboard-inset");
      delete dataset.keyboard;
    };
  }, []);
}
