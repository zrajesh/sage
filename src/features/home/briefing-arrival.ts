/**
 * The empty briefing card's promise (design 04 section 3): "Your first briefing arrives tomorrow at
 * 07:30". Pure, so the day words are unit tested. Public: arrivalText, pendingArrivalText.
 */
import type { BriefingKind } from "@/contracts/briefings";

const DAY_MS = 86_400_000;

const WHAT: Readonly<Record<BriefingKind, string>> = {
  daily: "Your first briefing",
  weekly: "Your first weekly review",
};

/** The calendar date of an instant in a time zone, as days since 1970 (for day differences). */
function dayNumber(instant: Date, timeZone: string | undefined): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
  return Math.round(Date.parse(`${parts}T00:00:00Z`) / DAY_MS);
}

/** The same promise without a time, for the server's HTML, where the viewer's clock is unknown. */
export function pendingArrivalText(kind: BriefingKind): string {
  return `${WHAT[kind]} arrives soon.`;
}

/**
 * When the next scheduled briefing arrives, in words relative to `now`. The time zone is the
 * viewer's unless one is given (tests pass one).
 */
export function arrivalText(input: {
  kind: BriefingKind;
  next: Date;
  now: Date;
  timeZone?: string;
  locale?: string;
}): string {
  const { kind, next, now, timeZone, locale } = input;
  const time = new Intl.DateTimeFormat(locale, { timeZone, timeStyle: "short" }).format(next);
  const days = dayNumber(next, timeZone) - dayNumber(now, timeZone);
  const day =
    days <= 0
      ? "today"
      : days === 1
        ? "tomorrow"
        : `on ${new Intl.DateTimeFormat(locale, { timeZone, weekday: "long" }).format(next)}`;
  return `${WHAT[kind]} arrives ${day} at ${time}.`;
}
