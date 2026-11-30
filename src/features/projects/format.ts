/** Date wording for project screens. Dates without a time are shown as written, never shifted. */
const { DateTimeFormat, RelativeTimeFormat } = Intl;

const dateFormat = new DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });

/** "12 Mar 2027" for an ISO calendar date such as 2027-03-12. */
export function formatDay(isoDate: string): string {
  return dateFormat.format(new Date(`${isoDate}T00:00:00Z`));
}

const relative = new RelativeTimeFormat(undefined, { numeric: "auto" });

/** Each unit with its length in seconds, largest first. */
const UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

/** "3 days ago" for a timestamp, measured from `now`; under a minute reads "now". */
export function formatAgo(isoTime: string, now: Date = new Date()): string {
  const seconds = (new Date(isoTime).getTime() - now.getTime()) / 1000;
  const fit = UNITS.find(([, size]) => Math.abs(seconds) >= size);
  if (fit === undefined) return relative.format(0, "second");
  const [unit, size] = fit;
  return relative.format(Math.round(seconds / size), unit);
}
