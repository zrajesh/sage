"use client";
/**
 * Swipe a list row away (design 06, section 4: notifications swipe to dismiss). Responsibility:
 * follow a touch sideways and call `onSwipe` when it ends as a deliberate swipe either way. Mouse and
 * pen are ignored, so desktop rows keep their buttons only, and vertical scrolling stays with the
 * browser (`touch-action: pan-y` on the row). Public: useSwipeAway.
 */
import { useCallback, useRef, useState, type PointerEvent } from "react";
import { swipeDirection } from "./swipe";

/** The row follows the finger this far, then stops, so the swipe always looks deliberate. */
const MAX_OFFSET = 120;

export function useSwipeAway(onSwipe: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [offset, setOffset] = useState(0);
  const reset = useCallback(() => {
    start.current = null;
    setOffset(0);
  }, []);
  const onPointerDown = useCallback((event: PointerEvent) => {
    const { pointerType, clientX, clientY } = event;
    if (pointerType === "touch") start.current = { x: clientX, y: clientY };
  }, []);
  const onPointerMove = useCallback((event: PointerEvent) => {
    const origin = start.current;
    if (origin === null) return;
    const { clientX, clientY } = event;
    const { x, y } = origin;
    const [dx, dy] = [clientX - x, clientY - y];
    if (Math.abs(dx) > Math.abs(dy)) setOffset(Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, dx)));
  }, []);
  const onPointerUp = useCallback(
    (event: PointerEvent) => {
      const origin = start.current;
      reset();
      if (origin === null) return;
      const { clientX, clientY } = event;
      const { x, y } = origin;
      if (swipeDirection(clientX - x, clientY - y) !== "none") onSwipe();
    },
    [onSwipe, reset],
  );
  return {
    offset,
    bind: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: reset },
  };
}
