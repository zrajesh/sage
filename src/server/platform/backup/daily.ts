/**
 * The daily backup (architecture 07 section 7, ADR-151): one sealed archive a UTC day in the private
 * file store, listed in `backups`, then older ones removed by the retention rule. Taking it twice on
 * the same day, or from two processes at once, stores one. Public: takeDailyBackup,
 * type DailyBackupResult.
 */
import type { Db } from "@/server/platform/db/tx";
import { uuidv7 } from "@/server/platform/db/ids";
import type { FileStore } from "@/server/platform/files/types";
import { createBackup } from "./create";
import { backupsToKeep } from "./retention";

export type DailyBackupResult =
  | { status: "taken"; day: string; bytes: number; rows: number; removed: number }
  | { status: "already_taken"; day: string };

async function prune(input: { db: Db; files: FileStore }): Promise<number> {
  const { db, files } = input;
  const all = await db<{ day: string }[]>`select day from backups`;
  const keep = backupsToKeep(all.map(({ day }) => day));
  const stale = all.map(({ day }) => day).filter((day) => !keep.has(day));
  if (stale.length === 0) return 0;
  // The rows go first, so no listed backup ever points at a removed file.
  const removed = await db<{ file_key: string }[]>`
    delete from backups where day in ${db(stale)} returning file_key`;
  for (const { file_key: fileKey } of removed) await files.remove(fileKey);
  return removed.length;
}

export async function takeDailyBackup(input: {
  db: Db;
  files: FileStore;
  key: string;
  now: Date;
}): Promise<DailyBackupResult> {
  const { db, files, key, now } = input;
  const day = now.toISOString().slice(0, 10);
  const [existing] = await db<{ id: string }[]>`select id from backups where day = ${day}`;
  if (existing !== undefined) return { status: "already_taken", day };
  const { archive, header } = await createBackup({ db, key, now });
  const rows = Object.values(header.tables).reduce((sum, count) => sum + count, 0);
  const fileKey = await files.put(archive);
  const inserted = await db<{ id: string }[]>`
    insert into backups (id, day, file_key, bytes, rows)
    values (${uuidv7()}, ${day}, ${fileKey}, ${archive.length}, ${rows})
    on conflict (day) do nothing returning id`;
  if (inserted.length === 0) {
    // Another process stored today's backup first; keep only one.
    await files.remove(fileKey);
    return { status: "already_taken", day };
  }
  const removed = await prune({ db, files });
  return { status: "taken", day, bytes: archive.length, rows, removed };
}
