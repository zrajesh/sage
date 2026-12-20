/**
 * When the owner last downloaded a backup, and how long ago that was in whole reminder periods, for
 * the monthly reminder (architecture 07 section 7, ADR-152). Responsibility: the download record.
 * Public: recordBackupDownload, downloadAge, REMINDER_PERIOD_DAYS, type DownloadAge.
 */
import type { Tx } from "@/server/platform/db/tx";

export const REMINDER_PERIOD_DAYS = 30;
const DAY_MS = 86_400_000;

export async function recordBackupDownload(
  tx: Tx,
  input: { userId: string; now: Date },
): Promise<void> {
  const { userId, now } = input;
  await tx`
    insert into user_settings (user_id, backup_downloaded_at) values (${userId}, ${now})
    on conflict (user_id) do update set backup_downloaded_at = excluded.backup_downloaded_at`;
}

export type DownloadAge = {
  /** The last download, or the account's start when there was none: the reminders count from it. */
  since: Date;
  /** Whole reminder periods since then; a reminder is due from 1. */
  periods: number;
};

/** Run with the owner set, so row-level security limits it to the owner's own rows. */
export async function downloadAge(
  tx: Tx,
  input: { userId: string; now: Date },
): Promise<DownloadAge | undefined> {
  const { userId, now } = input;
  const [row] = await tx<{ since: Date }[]>`
    select coalesce(s.backup_downloaded_at, u.created_at) as since
    from users u left join user_settings s on s.user_id = u.id where u.id = ${userId}`;
  if (row === undefined) return undefined;
  const days = Math.floor((now.getTime() - row.since.getTime()) / DAY_MS);
  return { since: row.since, periods: Math.max(0, Math.floor(days / REMINDER_PERIOD_DAYS)) };
}
