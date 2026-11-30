"use client";
/**
 * Installed-app support for the signed-in shell (architecture 05 section 9). Registers the
 * shell-only service worker in production builds and tracks whether the device is online, so the
 * shell can show the offline banner (design 04 section 23). Public: useServiceWorker, useIsOnline.
 */
import { useEffect, useSyncExternalStore } from "react";

export function useServiceWorker(): void {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    // A failed registration only means no offline page; the app works the same online.
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
  }, []);
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

export function useIsOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}
