/**
 * Owner profile for page headings. Responsibility: the owner's display name with their local date
 * and hour, from the profile time zone (UTC when none is set), so Home greets them by their own
 * clock. Public: ownerHeading, type OwnerHeading. Takes a withOwner() transaction.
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
