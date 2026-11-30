/**
 * Timeframes from the owner's words (TSK-6, TSK-7). Responsibility: turn a phrase such as "this
 * weekend", "tomorrow", "by Friday" or "14 December" into a start day and a due date relative to
 * the owner's today, by fixed rules and never by guess. A phrase with no single clear meaning
 * ("soon", "next Friday", "end of the sprint") comes back as "unclear", so Sage asks instead of
 * inventing a date. Public: resolveTimeframe, type Timeframe. Decisions: ADR-035.
 * Dates are ISO calendar days; weeks run Monday to Sunday.
 */

export type Timeframe =
  | { kind: "dates"; scheduledOn: string | null; dueDate: string }
  | { kind: "unclear"; phrase: string };

const DAY_MS = 86_400_000;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const MAX_DAYS_AHEAD = 3660;

const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const msOf = (day: string) => Date.parse(`${day}T00:00:00Z`);
const addDays = (day: string, days: number) => toDay(msOf(day) + days * DAY_MS);
const weekdayOf = (day: string) => new Date(msOf(day)).getUTCDay();

/** Days from `day` to the next `weekday` (0 = Sunday), counting `day` itself as 0. */
const daysUntil = (day: string, weekday: number) => (weekday - weekdayOf(day) + 7) % 7;

const dueOnly = (dueDate: string): Timeframe => ({ kind: "dates", scheduledOn: null, dueDate });
const span = (scheduledOn: string, dueDate: string): Timeframe => ({
  kind: "dates",
  scheduledOn,
  dueDate,
});

function weekendFrom(today: string, weeksAhead: number): Timeframe {
  const sunday = addDays(today, daysUntil(today, 0) + 7 * weeksAhead);
  const saturday = addDays(sunday, -1);
  return span(saturday > today ? saturday : today, sunday);
}

function weekFrom(today: string, weeksAhead: number): Timeframe {
  const sunday = addDays(today, daysUntil(today, 0) + 7 * weeksAhead);
  const monday = addDays(sunday, -6);
  return span(monday > today ? monday : today, sunday);
}

function endOfMonth(today: string): Timeframe {
  const date = new Date(msOf(today));
  const last = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0);
  return dueOnly(toDay(last));
}

/** The next `month day` on or after today; an impossible day (31 April) is unclear. */
function calendarDay(today: string, input: { month: number; day: number }): string | undefined {
  const { month, day } = input;
  const year = Number(today.slice(0, 4));
  for (const candidateYear of [year, year + 1]) {
    const ms = Date.UTC(candidateYear, month, day);
    const date = new Date(ms);
    if (date.getUTCMonth() !== month) return undefined;
    const candidate = toDay(ms);
    if (candidate >= today) return candidate;
  }
  return undefined;
}

const FIXED: Readonly<Record<string, (today: string) => Timeframe>> = {
  today: (today) => dueOnly(today),
  tonight: (today) => dueOnly(today),
  tomorrow: (today) => dueOnly(addDays(today, 1)),
  "this weekend": (today) => weekendFrom(today, 0),
  "the weekend": (today) => weekendFrom(today, 0),
  "next weekend": (today) => weekendFrom(today, 1),
  "this week": (today) => weekFrom(today, 0),
  "next week": (today) => weekFrom(today, 1),
  "this month": endOfMonth,
  "end of the month": endOfMonth,
  "the end of the month": endOfMonth,
  "end of month": endOfMonth,
  "end of this month": endOfMonth,
};

function weekdayPhrase(today: string, phrase: string): Timeframe | undefined {
  const match = /^(?:on |by |this )?([a-z]+)$/.exec(phrase);
  const weekday = WEEKDAYS.indexOf(match?.[1] ?? "");
  if (weekday < 0) return undefined;
  return dueOnly(addDays(today, daysUntil(today, weekday)));
}

function datePhrase(today: string, phrase: string): Timeframe | undefined {
  const iso = /^(?:on |by )?(\d{4}-\d{2}-\d{2})$/.exec(phrase)?.[1];
  if (iso !== undefined) {
    const isReal = toDay(msOf(iso)) === iso;
    return isReal && iso >= today ? dueOnly(iso) : undefined;
  }
  const dayFirst = /^(?:on |by )?(\d{1,2}) ([a-z]+)$/.exec(phrase);
  const monthFirst = /^(?:on |by )?([a-z]+) (\d{1,2})$/.exec(phrase);
  const [, day, month] = dayFirst ?? [];
  const [, otherMonth, otherDay] = monthFirst ?? [];
  const monthIndex = MONTHS.indexOf(month ?? otherMonth ?? "");
  const dayNumber = Number(day ?? otherDay);
  if (monthIndex < 0 || !Number.isInteger(dayNumber)) return undefined;
  const found = calendarDay(today, { month: monthIndex, day: dayNumber });
  return found === undefined ? undefined : dueOnly(found);
}

function inDaysPhrase(today: string, phrase: string): Timeframe | undefined {
  const match = /^in (\d{1,4}) (days?|weeks?)$/.exec(phrase);
  if (match === null) return undefined;
  const [, count = "0", unit = ""] = match;
  const days = Number(count) * (unit.startsWith("week") ? 7 : 1);
  return days > 0 && days <= MAX_DAYS_AHEAD ? dueOnly(addDays(today, days)) : undefined;
}

/**
 * Resolves the owner's phrase against their `today` (YYYY-MM-DD in their time zone). Returns
 * undefined for an empty phrase. A date in the past is unclear rather than silently moved.
 */
export function resolveTimeframe(phrase: string, today: string): Timeframe | undefined {
  const words = phrase
    .toLowerCase()
    .replace(/[.,!?]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (words === "") return undefined;
  const fixed = FIXED[words.replace(/^(?:by|for|over) /, "")];
  const resolved =
    fixed?.(today) ??
    weekdayPhrase(today, words) ??
    datePhrase(today, words) ??
    inDaysPhrase(today, words);
  return resolved ?? { kind: "unclear", phrase: phrase.trim() };
}
