import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { signInWithGithub } from "@/server/modules/access/service";
import { openBackup } from "@/server/platform/backup/archive";
import { recordBackupDownload } from "@/server/platform/backup/downloads";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedFileStore } from "@/server/platform/files/simulated-file-store";
import type { FileStore } from "@/server/platform/files/types";
import { runDailyBackup } from "@/workflows/daily-backup";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const db = postgres(TEST_DATABASE_URL, { max: 4, onnotice: () => undefined });
const directory = await mkdtemp(path.join(os.tmpdir(), "sage-daily-backup-"));
const files = createSimulatedFileStore(directory);
const key = "synthetic-backup-key-for-tests-only-0123456789";
const githubId = "9811";
const login = "sim-daily-backup-owner";
const identity = { id: githubId, login };
let ownerId = "";

function at(day: string): Date {
  return new Date(`${day}T03:00:00Z`);
}

async function listed(): Promise<{ day: string; file_key: string }[]> {
  return await db<{ day: string; file_key: string }[]>`
    select day, file_key from backups order by day`;
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await db`truncate users cascade`;
  await db`insert into allowed_identities (id, provider, external_id)
    values (gen_random_uuid(), 'github', ${githubId}) on conflict do nothing`;
  ({ userId: ownerId } = await signInWithGithub(db, {
    identity,
    userAgent: null,
    now: at("2026-12-01"),
  }));
});

beforeEach(async () => {
  for (const { file_key: fileKey } of await listed()) await files.remove(fileKey);
  await db`delete from backups`;
});

afterAll(async () => {
  await db`delete from backups`;
  await db`truncate users cascade`;
  await db`delete from allowed_identities where external_id = ${githubId}`;
  await db.end();
  await rm(directory, { recursive: true, force: true });
});

describe("daily backup (architecture 07 section 7)", () => {
  it("stores one sealed archive a day in the file store and lists it", async () => {
    const first = await runDailyBackup({ db, files, key, now: at("2026-12-20") });
    expect(first?.status).toBe("taken");
    const again = await runDailyBackup({ db, files, key, now: at("2026-12-20") });
    expect(again).toEqual({ status: "already_taken", day: "2026-12-20" });
    const [row, ...rest] = await listed();
    expect(rest).toHaveLength(0);
    const bytes = await files.get(row?.file_key ?? "");
    expect(bytes).toBeDefined();
    const body = openBackup({ key, sealed: Buffer.from(bytes ?? []) }).toString("utf8");
    expect(body).toContain(login);
    expect(body).not.toContain('"backups"');
  });

  it("stores one archive when two processes take the same day's backup at once", async () => {
    const results = await Promise.all([
      runDailyBackup({ db, files, key, now: at("2026-12-20") }),
      runDailyBackup({ db, files, key, now: at("2026-12-20") }),
    ]);
    expect(results.map((result) => result?.status).sort()).toEqual(["already_taken", "taken"]);
    expect(await listed()).toHaveLength(1);
    expect(await readdir(directory)).toHaveLength(1);
  });

  it("keeps 7 daily and 4 weekly backups and removes the other files", async () => {
    const start = new Date("2026-11-01T03:00:00Z").getTime();
    for (let index = 0; index < 50; index += 1) {
      await runDailyBackup({ db, files, key, now: new Date(start + index * 86_400_000) });
    }
    const days = (await listed()).map(({ day }) => day);
    expect(days).toEqual([
      "2026-11-29",
      "2026-12-06",
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    expect(await readdir(directory)).toHaveLength(days.length);
  });

  it("notifies the owner once a day when the backup fails, and stores nothing", async () => {
    const broken: FileStore = {
      ...files,
      put: () => Promise.reject(new Error("store unavailable")),
    };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(
        runDailyBackup({ db, files: broken, key, now: at("2026-12-21") }),
      ).rejects.toThrow("store unavailable");
    }
    expect(await listed()).toHaveLength(0);
    const notices = await withOwner(db, ownerId, async (tx) => {
      return await tx<{ type: string; priority: string; link: string }[]>`
        select type, priority, link from notifications where type = 'backup_failed'`;
    });
    expect(notices).toEqual([{ type: "backup_failed", priority: "high", link: "/settings" }]);
  });

  it("does nothing without a backup key", async () => {
    expect(await runDailyBackup({ db, files, key: undefined, now: at("2026-12-22") })).toBe(
      undefined,
    );
    expect(await listed()).toHaveLength(0);
  });
});

describe("monthly reminder to download a backup (architecture 07 section 7, ADR-152)", () => {
  async function reminders(): Promise<{ title: string; link: string }[]> {
    return await withOwner(db, ownerId, async (tx) => {
      return await tx<{ title: string; link: string }[]>`
        select title, link from notifications where type = 'backup_download_due'
        order by created_at`;
    });
  }

  async function startAccount(day: string): Promise<void> {
    await withOwner(db, ownerId, async (tx) => {
      await tx`update users set created_at = ${at(day)} where id = ${ownerId}`;
      await tx`update user_settings set backup_downloaded_at = null where user_id = ${ownerId}`;
      await tx`delete from notifications where type = 'backup_download_due'`;
    });
  }

  it("reminds 30 days after the account started, once, then again 30 days later", async () => {
    await startAccount("2026-10-01");
    await runDailyBackup({ db, files, key, now: at("2026-10-30") });
    expect(await reminders()).toHaveLength(0);
    await runDailyBackup({ db, files, key, now: at("2026-10-31") });
    await runDailyBackup({ db, files, key, now: at("2026-11-01") });
    await runDailyBackup({ db, files, key, now: at("2026-11-29") });
    expect(await reminders()).toEqual([
      { title: "Download a copy of your backup", link: "/settings" },
    ]);
    await runDailyBackup({ db, files, key, now: at("2026-11-30") });
    expect(await reminders()).toHaveLength(2);
  });

  it("counts from the last download instead of the account's start", async () => {
    await startAccount("2026-09-01");
    await withOwner(db, ownerId, (tx) =>
      recordBackupDownload(tx, { userId: ownerId, now: at("2026-11-15") }),
    );
    await runDailyBackup({ db, files, key, now: at("2026-12-14") });
    expect(await reminders()).toHaveLength(0);
    await runDailyBackup({ db, files, key, now: at("2026-12-15") });
    expect(await reminders()).toHaveLength(1);
  });

  it("does not remind while more than one owner exists, since downloads are refused then", async () => {
    await startAccount("2026-09-01");
    const second = { id: "9812", login: "sim-daily-backup-second" };
    await db`insert into allowed_identities (id, provider, external_id)
      values (gen_random_uuid(), 'github', ${second.id}) on conflict do nothing`;
    const { userId } = await signInWithGithub(db, {
      identity: second,
      userAgent: null,
      now: at("2026-12-01"),
    });
    try {
      await runDailyBackup({ db, files, key, now: at("2026-12-20") });
      expect(await reminders()).toHaveLength(0);
    } finally {
      await withOwner(db, userId, (tx) => tx`delete from users where id = ${userId}`);
      await db`delete from allowed_identities where external_id = ${second.id}`;
    }
  });
});
