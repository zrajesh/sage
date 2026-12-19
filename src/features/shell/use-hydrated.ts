"use client";
/**
 * Whether the page is interactive in the browser. Responsibility: let text that depends on the
 * browser (its locale, time zone or clock, such as "3 days ago" or a short date) render only
 * after hydration, because screens with server-loaded first data (ADR-146) render on the server
 * too, where those differ, and a mismatch makes React discard the server's HTML.
 * Public: useHydrated.
 */
import { useSyncExternalStore } from "react";

const subscribe = () => () => undefined;

/** False on the server and during hydration, true afterwards. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
