/**
 * Which daily backups to keep (architecture 07 section 7: 7 daily and 4 weekly, ADR-151).
 * Public: backupsToKeep, DAILY_KEPT, WEEKLY_KEPT.
 */
export const DAILY_KEPT = 7;
export const WEEKLY_KEPT = 4;

const MS_PER_DAY = 86_400_000;

/** The Monday (UTC) of the week a `YYYY-MM-DD` day falls in, as `YYYY-MM-DD`. */
function weekOf(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  const sinceMonday = (date.getUTCDay() + 6) % 7;
  return new Date(date.getTime() - sinceMonday * MS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * The days to keep among `days` (UTC `YYYY-MM-DD`): the newest DAILY_KEPT, plus the newest backup
 * of each of the WEEKLY_KEPT newest weeks that have one. Everything else may be removed.
 */
export function backupsToKeep(days: readonly string[]): Set<string> {
  const newestFirst = [...new Set(days)].sort().reverse();
  const keep = new Set(newestFirst.slice(0, DAILY_KEPT));
  const weeks = new Set<string>();
  for (const day of newestFirst) {
    const week = weekOf(day);
    if (weeks.has(week)) continue;
    if (weeks.size === WEEKLY_KEPT) break;
    weeks.add(week);
    keep.add(day);
  }
  return keep;
}
