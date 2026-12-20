/**
 * Runs the daily backup from the daily reconciler (architecture 07 section 7, ADR-151) and tells
 * every owner when it fails (NTF-4), and reminds the owner once a month to download a copy (ADR-152).
 * Logs counts only, never row content. Public: runDailyBackup.
 */
import { notify } from "@/server/modules/notifications/service";
import { downloadAge } from "@/server/platform/backup/downloads";
import { takeDailyBackup, type DailyBackupResult } from "@/server/platform/backup/daily";
import { listOwnerIds } from "@/server/platform/db/owners";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import type { FileStore } from "@/server/platform/files/types";
import { log } from "@/server/platform/http/logger";

type Deps = { db: Db; files: FileStore; key: string | undefined; now: Date };

async function notifyFailure(input: { db: Db; day: string }): Promise<void> {
  const { db, day } = input;
  for (const userId of await listOwnerIds(db)) {
    await withOwner(db, userId, async (tx) => {
      await notify(tx, {
        userId,
        type: "backup_failed",
        priority: "high",
        title: `The backup for ${day} failed`,
        reason:
          "Sage takes an encrypted backup every day. It tries again within the hour; if this keeps " +
          "happening, take one by hand with the backup runbook.",
        link: "/settings",
        dedupeKey: `backup_failed:${day}`,
      });
    });
  }
}

/**
 * A copy in the same provider does not survive losing the account (architecture 07 section 7), so
 * after 30 days without a download the owner gets one reminder, and another every 30 days after.
 * Downloads are served only while one owner exists, so only then is there anything to remind of.
 */
async function remindToDownload(input: { db: Db; now: Date }): Promise<void> {
  const { db, now } = input;
  const owners = await listOwnerIds(db);
  const [userId] = owners;
  if (owners.length !== 1 || userId === undefined) return;
  await withOwner(db, userId, async (tx) => {
    const age = await downloadAge(tx, { userId, now });
    if (age === undefined) return;
    const { since, periods } = age;
    if (periods < 1) return;
    await notify(tx, {
      userId,
      type: "backup_download_due",
      priority: "normal",
      title: "Download a copy of your backup",
      reason:
        "Sage keeps its backups with the same host as your data. Keep a copy elsewhere too: " +
        "choose Download backup in Settings, Data, and store it with your backup key.",
      link: "/settings",
      dedupeKey: `backup_download_due:${since.toISOString()}:${periods}`,
      now,
    });
  });
}

/** Takes today's backup unless one exists. Without a backup key (development only) it does nothing. */
export async function runDailyBackup(deps: Deps): Promise<DailyBackupResult | undefined> {
  const { db, files, key, now } = deps;
  if (key === undefined) return undefined;
  try {
    const result = await takeDailyBackup({ db, files, key, now });
    if (result.status === "taken") {
      const { bytes, rows, removed } = result;
      log("info", "backup.taken", { bytes, rows, removed });
    }
    await remindToDownload({ db, now }).catch((error: unknown) => {
      log("error", "backup.reminder_failed", {
        causeName: error instanceof Error ? error.name : typeof error,
      });
    });
    return result;
  } catch (error) {
    log("error", "backup.failed", {
      causeName: error instanceof Error ? error.name : typeof error,
    });
    await notifyFailure({ db, day: now.toISOString().slice(0, 10) });
    throw error;
  }
}
