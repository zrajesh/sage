/**
 * Calendar days and clock times in the owner's profile time zone (ADR-149). Responsibility: the
 * same day and time on the server and in the browser, whatever their own zones and languages, so
 * Activity's day groups can be rendered on the server, and the start of a day in that zone for
 * the date filters. Public: zonedParts, zonedDayStart, usableTimeZone, type ZonedParts.
 */
const { DateTimeFormat } = Intl;

export type ZonedParts = {
  /** The calendar day, YYYY-MM-DD. */
  day: string;
  /** The 24-hour clock time, HH:MM. */
  time: string;
};

const formats = new Map<string, Intl.DateTimeFormat>();

/** Numeric parts only, so the answer does not depend on the runtime's language data. */
function formatFor(timeZone: string): Intl.DateTimeFormat {
  const known = formats.get(timeZone);
  if (known !== undefined) return known;
  const made = new DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  formats.set(timeZone, made);
  return made;
}

type Fields = { year: string; month: string; day: string; hour: string; minute: string };

function fieldsOf(instant: Date, timeZone: string): Fields & { second: string } {
  const parts = formatFor(timeZone).formatToParts(instant);
  const part = (wanted: Intl.DateTimeFormatPartTypes) =>
    parts.find(({ type }) => type === wanted)?.value ?? "";
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
  };
}

/** Whether the runtime knows the zone; an unknown name would make every format throw. */
export function usableTimeZone(name: string): boolean {
  try {
    formatFor(name);
    return true;
  } catch {
    return false;
  }
}

export function zonedParts(instant: Date, timeZone: string): ZonedParts {
  const { year, month, day, hour, minute } = fieldsOf(instant, timeZone);
  return { day: `${year}-${month}-${day}`, time: `${hour}:${minute}` };
}

/** Milliseconds the zone's wall clock is ahead of UTC at that instant. */
function offsetAt(instant: number, timeZone: string): number {
  const { year, month, day, hour, minute, second } = fieldsOf(new Date(instant), timeZone);
  const wall = Date.UTC(+year, +month - 1, +day, +hour, +minute, +second);
  return wall - Math.floor(instant / 1000) * 1000;
}

/**
 * The instant a calendar day (YYYY-MM-DD) starts in the zone, as ISO text; `dayOffset` 1 gives the
 * start of the next day. Null for text that is not such a day.
 */
export function zonedDayStart(day: string, dayOffset: number, timeZone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (match === null) return null;
  const [, year = "", month = "", date = ""] = match;
  const midnight = Date.UTC(Number(year), Number(month) - 1, Number(date) + dayOffset);
  // Two passes settle days whose offset differs from the one at UTC midnight (a clock change).
  const first = midnight - offsetAt(midnight, timeZone);
  const settled = midnight - offsetAt(first, timeZone);
  return new Date(settled).toISOString();
}
