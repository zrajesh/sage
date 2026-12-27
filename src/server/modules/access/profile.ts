/**
 * Owner profile for page headings. Responsibility: the owner's display name with their local date
 * and hour, from the profile time zone (UTC when none is set), so Home greets them by their own
 * clock, and the owner's local date for modules that plan by day (tasks, projects).
 * The shell's account menu shows ownerName: the display name, else the sign-in login.
 * Public: ownerHeading, ownerName, ownerToday, ownerTimeZone, type OwnerHeading. Takes a withOwner() transaction.
 */
import type { Tx } from "@/server/platform/db/tx";

export type OwnerHeading = {
  name: string;
  /** The owner's local date, YYYY-MM-DD. */
  today: string;
  /** The owner's local hour, 0 to 23. */
  hour: number;
};

export async function ownerHeading(tx: Tx): Promise<OwnerHeading> {
  const rows = await tx<OwnerHeading[]>`
    with zone as (
      select coalesce((select time_zone from user_profiles limit 1), 'UTC') as name
    )
    select coalesce((select display_name from user_profiles limit 1), '') as name,
      (now() at time zone zone.name)::date::text as today,
      extract(hour from now() at time zone zone.name)::int as hour
    from zone`;
  const [row] = rows;
  const now = new Date();
  return row ?? { name: "", today: now.toISOString().slice(0, 10), hour: now.getUTCHours() };
}

/** The name the shell shows: the profile's display name, else the sign-in login, else empty. */
export async function ownerName(tx: Tx): Promise<string> {
  const rows = await tx<{ name: string }[]>`
    select coalesce(
      nullif(trim((select display_name from user_profiles limit 1)), ''),
      -- Filtered as well as row-level security: the sign-in lookup policy also reads users.
      (select login from users where id = nullif(current_setting('app.user_id', true), '')::uuid),
      '') as name`;
  return rows[0]?.name ?? "";
}

/** The owner's local date (YYYY-MM-DD) in their profile time zone, UTC when none is set. */
export async function ownerToday(tx: Tx): Promise<string> {
  const rows = await tx<{ today: string }[]>`
    select (now() at time zone coalesce(
      (select time_zone from user_profiles limit 1), 'UTC'))::date::text as today`;
  return rows[0]?.today ?? new Date().toISOString().slice(0, 10);
}

/** The owner's profile time zone (an IANA name), UTC when none is set. */
export async function ownerTimeZone(tx: Tx): Promise<string> {
  const rows = await tx<{ name: string }[]>`
    select coalesce((select time_zone from user_profiles limit 1), 'UTC') as name`;
  return rows[0]?.name ?? "UTC";
}
