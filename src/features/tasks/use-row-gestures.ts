"use client";
/**
 * Touch gestures for one task row (design 06, section 4): swipe right completes, swipe left or a
 * long press opens the row actions. Mouse and pen are ignored, so desktop rows behave as before.
 * The row follows the finger sideways (up to 96 px) while vertical scrolling stays with the
 * browser (`touch-action: pan-y` on the row). Public: useRowGestures.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { LONG_PRESS_MS, isLongPressCancelled, swipeOutcome } from "./gestures";

const MAX_OFFSET = 96;

export function useRowGestures(handlers: { onComplete: () => void; onMore: () => void }) {
  const { onComplete, onMore } = handlers;
  const start = useRef<{ x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // A long press already opened the actions, so the click that follows must not open the task.
  const isPressHandled = useRef(false);
  const [offset, setOffset] = useState(0);
  const stopTimer = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
  }, []);
  useEffect(() => stopTimer, [stopTimer]);
  const reset = useCallback(() => {
    stopTimer();
    start.current = null;
    setOffset(0);
  }, [stopTimer]);
  const onPointerDown = useCallback(
    (event: PointerEvent) => {
      const { pointerType, clientX, clientY } = event;
      if (pointerType !== "touch") return;
      start.current = { x: clientX, y: clientY };
      isPressHandled.current = false;
      timer.current = setTimeout(() => {
        isPressHandled.current = true;
        reset();
        onMore();
      }, LONG_PRESS_MS);
    },
    [onMore, reset],
  );
  const onPointerMove = useCallback(
    (event: PointerEvent) => {
      const origin = start.current;
      if (origin === null) return;
      const { clientX, clientY } = event;
      const { x, y } = origin;
      const [dx, dy] = [clientX - x, clientY - y];
      if (isLongPressCancelled(dx, dy)) stopTimer();
      if (Math.abs(dx) > Math.abs(dy)) setOffset(Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, dx)));
    },
    [stopTimer],
  );
  const onPointerUp = useCallback(
    (event: PointerEvent) => {
      const origin = start.current;
      reset();
      if (origin === null) return;
      const { clientX, clientY } = event;
      const { x, y } = origin;
      const outcome = swipeOutcome(clientX - x, clientY - y);
      if (outcome === "complete") onComplete();
      if (outcome === "more") onMore();
    },
    [onComplete, onMore, reset],
  );
  const onTouchEnd = useCallback((event: React.TouchEvent) => {
    if (!isPressHandled.current) return;
    isPressHandled.current = false;
    // Stops the click the browser would send next: it would land on the sheet's backdrop and
    // close the actions that just opened, or open the task under the finger.
    event.preventDefault();
  }, []);
  const onContextMenu = useCallback((event: React.MouseEvent) => {
    // A touch long press opens Sage's own actions, not the browser's menu.
    if (start.current !== null || isPressHandled.current) event.preventDefault();
  }, []);
  return {
    offset,
    bind: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: reset,
      onTouchEnd,
      onContextMenu,
    },
  };
}
