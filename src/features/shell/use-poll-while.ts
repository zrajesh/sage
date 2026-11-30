"use client";
/**
 * Refresh while something is still changing (design 05, data states). Responsibility: call
 * `refresh` every `intervalMs` while `isActive` and the page is visible, and once more when the
 * page becomes visible again. A hidden tab asks for nothing. Public: usePollWhile.
 * `refresh` must be a stable reference (useCallback).
 */
import { useEffect } from "react";

export function usePollWhile(refresh: () => void, isActive: boolean, intervalMs: number): void {
  useEffect(() => {
    if (!isActive) return;
    const isVisible = () => document.visibilityState === "visible";
    const timer = setInterval(() => {
      if (isVisible()) refresh();
    }, intervalMs);
    const onVisibility = () => {
      if (isVisible()) refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh, isActive, intervalMs]);
}
