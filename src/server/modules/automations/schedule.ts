/**
 * Schedule arithmetic for time triggers (AUT-1; architecture 07 section 2; ADR-042). Responsibility:
 * turn "every weekday at 08:00" in the owner's time zone into exact instants, one per local day,
 * including across daylight-saving changes, and describe a schedule in words for the editor.
 * Rules: a wall time skipped by a spring-forward change runs the same amount later (02:30 becomes
 * 03:30); a wall time that happens twice in a fall-back change runs once, at the first. Pure: no
 * clock, no database. Public: occurrencesBetween, nextOccurrences, describeSchedule, isTimeZone.
 */
import type { Schedule } from "@/contracts/automations";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** A window longer than this is refused: the reconciler plans a day ahead, the editor a few runs. */
const MAX_WINDOW_DAYS = 400;
const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

type LocalDate = { year: number; month: number; day: number };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Whether the runtime knows this IANA time zone name. */
export function isTimeZone(timeZone: string): boolean {
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** The wall clock in `timeZone` at `instant`, read as if it were UTC, in milliseconds. */
function wallClockMs(instant: number, timeZone: string): number {
  const parts: Record<string, number> = {};
  for (const { type, value } of formatterFor(timeZone).formatToParts(instant)) {
    parts[type] = Number(value);
  }
  const { year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0 } = parts;
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

/** How far the zone's wall clock is ahead of UTC at `instant`. */
const offsetMs = (instant: number, timeZone: string) =>
  wallClockMs(instant, timeZone) - Math.floor(instant / 1000) * 1000;

/**
 * The instant at which the wall clock in `timeZone` shows `wall` (wall time read as UTC). A time
 * skipped by a spring-forward change maps to the same amount after the change; a time shown twice
 * maps to its first showing.
 */
function instantOfWallClock(wall: number, timeZone: string): number {
  // The offsets just before and just after the wall time cover any change near it.
  const before = offsetMs(wall - DAY_MS, timeZone);
  const after = offsetMs(wall + DAY_MS, timeZone);
  const candidates = [wall - before, wall - after].filter(
    (instant) => wallClockMs(instant, timeZone) === wall,
  );
  if (candidates.length > 0) {
    return Math.min(...candidates);
  }
  // Skipped: keep the offset from before the change, which lands the same amount after it.
  return wall - before;
}

function minutesOf(time: string): number {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

const ALL_DAYS: readonly number[] = [0, 1, 2, 3, 4, 5, 6];
const WORKING_DAYS: readonly number[] = [1, 2, 3, 4, 5];

/** The weekdays (0 is Sunday) a schedule runs on. */
function daysOf(schedule: Schedule): readonly number[] {
  if ("days" in schedule) {
    return schedule.days;
  }
  const { frequency } = schedule;
  return frequency === "weekdays" ? WORKING_DAYS : ALL_DAYS;
}

function localDateOf(instant: number, timeZone: string): LocalDate {
  const wall = new Date(wallClockMs(instant, timeZone));
  return { year: wall.getUTCFullYear(), month: wall.getUTCMonth() + 1, day: wall.getUTCDate() };
}

/**
 * Every run of `schedule` in `timeZone` at or after `from` and before `to`, oldest first. Exactly one
 * run per local day the schedule covers, so repeating the call plans the same instants.
 */
export function occurrencesBetween(
  schedule: Schedule,
  window: { timeZone: string; from: Date; to: Date },
): Date[] {
  const { timeZone, from, to } = window;
  const start = from.getTime();
  const end = to.getTime();
  if (!(end > start)) {
    return [];
  }
  if (end - start > MAX_WINDOW_DAYS * DAY_MS) {
    throw new RangeError("schedule window too long");
  }
  const { year, month, day } = localDateOf(start, timeZone);
  const timeMs = minutesOf(schedule.time) * MINUTE_MS;
  const days = daysOf(schedule);
  const runs: Date[] = [];
  // Start a day early: the first local day can begin before `from` in UTC.
  for (let date = Date.UTC(year, month - 1, day) - DAY_MS; date < end + DAY_MS; date += DAY_MS) {
    if (!days.includes(new Date(date).getUTCDay())) {
      continue;
    }
    const instant = instantOfWallClock(date + timeMs, timeZone);
    if (instant >= start && instant < end) {
      runs.push(new Date(instant));
    }
  }
  return runs;
}

/** The next `count` runs strictly after `after` (the editor shows three). */
export function nextOccurrences(
  schedule: Schedule,
  input: { timeZone: string; after: Date; count: number },
): Date[] {
  const { timeZone, after, count } = input;
  const from = new Date(after.getTime() + 1);
  // Two weeks always holds at least one run of any schedule; widen until enough are found.
  for (let days = 14; ; days *= 2) {
    const to = new Date(from.getTime() + Math.min(days, MAX_WINDOW_DAYS) * DAY_MS);
    const runs = occurrencesBetween(schedule, { timeZone, from, to });
    if (runs.length >= count || days >= MAX_WINDOW_DAYS) {
      return runs.slice(0, count);
    }
  }
}

function listOf(words: readonly string[]): string {
  if (words.length <= 1) {
    return words.join("");
  }
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`;
}

/** "Every weekday at 08:00, your time zone" (design 04 section 15). */
export function describeSchedule(schedule: Schedule): string {
  const { time, frequency } = schedule;
  const suffix = `at ${time}, your time zone`;
  if (frequency === "weekdays") {
    return `Every weekday ${suffix}`;
  }
  // Monday first, as the editor lists them.
  const days = [...new Set(daysOf(schedule))].toSorted((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (days.length === ALL_DAYS.length) {
    return `Every day ${suffix}`;
  }
  return `Every ${listOf(days.map((day) => WEEKDAY_NAMES[day] ?? ""))} ${suffix}`;
}
