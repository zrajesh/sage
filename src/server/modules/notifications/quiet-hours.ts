/**
 * Quiet hours and the local day for notifications (NTF-2; ADR-047). Pure: wall times in the owner's
 * time zone become instants through the shared schedule arithmetic, so daylight-saving changes are
 * handled the same way as automation runs.
 * Public: quietUntil, localDayStart.
 */
import type { NotificationPreferences } from "@/contracts/notifications";
import { nextOccurrences, occurrencesBetween } from "@/server/platform/time/schedule";

const HOUR_MS = 3_600_000;

const nextAt = (time: string, input: { timeZone: string; now: Date }): Date | undefined => {
  const { timeZone, now } = input;
  return nextOccurrences({ frequency: "daily", time }, { timeZone, after: now, count: 1 })[0];
};

/**
 * When the current quiet hours end, or null when it is not quiet now. Quiet hours run from `start`
 * up to `end`; an end before the start wraps past midnight. It is quiet exactly when the next end
 * comes before the next start.
 */
export function quietUntil(
  quietHours: NotificationPreferences["quietHours"],
  input: { timeZone: string; now: Date },
): Date | null {
  const { isEnabled, start, end } = quietHours;
  if (!isEnabled || start === end) {
    return null;
  }
  const nextStart = nextAt(start, input);
  const nextEnd = nextAt(end, input);
  if (nextStart === undefined || nextEnd === undefined) {
    return null;
  }
  return nextEnd < nextStart ? nextEnd : null;
}

/** The instant the owner's current local day began (local midnight, or the first hour after it). */
export function localDayStart(input: { timeZone: string; now: Date }): Date {
  const { timeZone, now } = input;
  const midnights = occurrencesBetween(
    { frequency: "daily", time: "00:00" },
    { timeZone, from: new Date(now.getTime() - 26 * HOUR_MS), to: new Date(now.getTime() + 1) },
  );
  return midnights.at(-1) ?? new Date(now.getTime() - 24 * HOUR_MS);
}
