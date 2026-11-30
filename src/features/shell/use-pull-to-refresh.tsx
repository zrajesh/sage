"use client";
/**
 * Pull to refresh for list screens on phones (design 06, section 4: Home, Tasks, Activity,
 * Notifications). Responsibility: follow a touch that starts at the top of the page, show how far
 * it has pulled, and call `onRefresh` when released past the threshold; the screen then shows its
 * own refreshing state, never a blank page. While mounted, the browser's own pull-to-reload is
 * turned off so the two never both fire. Public: usePullToRefresh, PullIndicator.
 */
import { useEffect, useRef, useState } from "react";
import { pullProgress } from "./pull-to-refresh";

export function usePullToRefresh(onRefresh: () => void): number {
  const [height, setHeight] = useState(0);
  const startY = useRef<number | null>(null);
  const latest = useRef(onRefresh);
  useEffect(() => {
    latest.current = onRefresh;
  }, [onRefresh]);
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.overscrollBehaviorY;
    root.style.overscrollBehaviorY = "contain";
    const onStart = (event: TouchEvent) => {
      const [touch] = event.touches;
      startY.current = window.scrollY === 0 && touch !== undefined ? touch.clientY : null;
    };
    const onMove = (event: TouchEvent) => {
      const [touch] = event.touches;
      if (startY.current === null || touch === undefined) return;
      setHeight(pullProgress(touch.clientY - startY.current).height);
    };
    const onEnd = (event: TouchEvent) => {
      const [touch] = event.changedTouches;
      const start = startY.current;
      startY.current = null;
      setHeight(0);
      if (start !== null && touch !== undefined && pullProgress(touch.clientY - start).isReady) {
        latest.current();
      }
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      root.style.overscrollBehaviorY = previous;
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, []);
  return height;
}

/** The space that opens above the list while pulling, with what letting go will do. */
export function PullIndicator({ height }: { height: number }) {
  if (height === 0) return null;
  const { isReady } = pullProgress(height * 2);
  return (
    <div
      aria-hidden="true"
      style={{ height }}
      className="-mb-5 flex items-end justify-center overflow-hidden text-sm text-muted"
    >
      <span className="pb-2">{isReady ? "Release to refresh" : "Pull to refresh"}</span>
    </div>
  );
}
