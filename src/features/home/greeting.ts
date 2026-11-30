/**
 * Home heading text (design 04, section 3). Responsibility: the greeting for the owner's local hour
 * and the heading date, both from values the server computed in the owner's time zone, so the page
 * never greets by the browser's or the server's clock. Public: greetingFor, headingDate.
 */

/** "Good morning" from 05:00, "Good afternoon" from 12:00, "Good evening" from 18:00 until 05:00. */
export function greetingFor(input: { name: string; hour: number }): string {
  const { name, hour } = input;
  let part = "evening";
  if (hour >= 5 && hour < 12) part = "morning";
  else if (hour >= 12 && hour < 18) part = "afternoon";
  const trimmed = name.trim();
  return trimmed === "" ? `Good ${part}` : `Good ${part}, ${trimmed}`;
}

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "Mon 30 Nov 2026" for the owner's local date (YYYY-MM-DD); the date is read as a UTC day. */
export function headingDate(today: string): string {
  return dateFormat.format(new Date(`${today}T00:00:00Z`)).replaceAll(",", "");
}
