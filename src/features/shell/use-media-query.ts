"use client";
/**
 * Whether a CSS media query matches now, following changes (window resized or rotated).
 * The server and the first render assume `serverValue`. Public: useMediaQuery, WIDE_QUERY.
 */
import { useCallback, useSyncExternalStore } from "react";

/** The `md` breakpoint (48rem): wider layouts such as the task board start here (design 06). */
export const WIDE_QUERY = "(min-width: 48rem)";

export function useMediaQuery(query: string, serverValue = false): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => {
        list.removeEventListener("change", onChange);
      };
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}
