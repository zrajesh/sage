"use client";
/**
 * Elapsed time of unfinished work (WF-2). Responsibility: show how long something has been going,
 * ticking once a second while the page is visible. The start comes from the server and the clock
 * from this device, so a device clock behind the server reads as zero, never as negative time.
 * Public: ElapsedTime, formatElapsed.
 */
import { useEffect, useState } from "react";

const TICK_MS = 1000;

/** "45 s", "2 min 5 s", "1 h 3 min": whole units, because the value changes every second. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) {
    const seconds = total % 60;
    return seconds === 0 ? `${minutes} min` : `${minutes} min ${seconds} s`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours.toLocaleString()} h` : `${hours.toLocaleString()} h ${rest} min`;
}

function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    tick();
    const timer = setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}

/**
 * The time since `since` (an ISO date), as text inside a `<time>` element. It renders nothing
 * until mounted, so the server and the first client render agree.
 */
export function ElapsedTime({ since }: { since: string }) {
  const now = useNow();
  if (now === null) return null;
  const ms = Math.max(0, now - new Date(since).getTime());
  return <time dateTime={`PT${Math.floor(ms / 1000)}S`}>{formatElapsed(ms)}</time>;
}
