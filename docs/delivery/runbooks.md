# Runbooks (task 9.6)

Steps for the owner when something has to be recovered or changed by hand. Commands run from a
checkout of the repository on the owner's computer, with `pnpm install` done. Values in angle
brackets are placeholders; never paste real secrets into issues, commits or chat.

## 1. Backup and restore

Architecture 07 section 7 sets the targets: lose at most 24 hours of data, restore within 2 hours.

**What a backup holds.** Every database table and column (sealed credentials stay sealed with
`ENCRYPTION_KEY`), read in one consistent snapshot, except the short-lived `idempotency_keys` and
`rate_limit_buckets`. Uploaded original files live in the private file store, not in the backup;
the data export (Settings, Data) holds them. The file is compressed, then encrypted with AES-256-GCM
under a key derived from `BACKUP_KEY` (ADR-150). It cannot be opened without that key, and a changed
or cut file is refused.

**Keep `BACKUP_KEY` outside the hosting account** (a password manager). It is at least 32
characters. Without it no backup can be restored; with it alone nobody can read the database.

### Daily backups

Sage takes one backup a day by itself (ADR-151): the daily job seals the whole database with
`BACKUP_KEY` and stores the file in the private file store. It keeps the newest 7 days and one
backup from each of the 4 newest weeks, and removes older files. When a backup fails, Sage sends a
"Backup failed" notification (in-app, push and email) and tries again within the hour. If it keeps
failing, check the deployment logs for `backup.failed` (the log names the error type only) and take
a backup by hand as below. The deployment refuses to start without `BACKUP_KEY`.

### Take a backup from your computer

```sh
DATABASE_URL='<connection string of the database to back up>' BACKUP_KEY='<backup key>' \
  pnpm backup:create sage-backup-<date>.bin
```

The command prints the row count of each table. The file is written readable by you only. The role
in `DATABASE_URL` needs read access to `drizzle.__drizzle_migrations` (the backup records the
schema version); the deployment guide grants it to the application role.

### Restore into an empty database

1. Create an empty database with pgvector (on Neon: a new branch or project, then
   `create extension vector;` as its owner).
2. Check out the release that wrote the backup, or a later one. A restore into an older schema is
   refused; columns added by later migrations keep their defaults.
3. Run:

   ```sh
   DATABASE_MIGRATION_URL='<owner role connection string of the empty database>' \
   DATABASE_URL='<application role connection string of the same database>' \
   BACKUP_KEY='<backup key>' pnpm backup:restore sage-backup-<date>.bin
   ```

   The command applies the migrations with the owner role, refuses a database that already holds
   data, writes every row as the application role with its owner set (row-level security stays on)
   and
   checks each table's count before committing. Any failure leaves the database empty.

4. Point the deployment's `DATABASE_URL` (and `DATABASE_MIGRATION_URL`) at the restored database,
   redeploy, sign in and open Home, Chat, Memory and Activity.
5. Connected accounts keep working only if `ENCRYPTION_KEY` is the same as when the backup was taken;
   otherwise reconnect them in Settings, Integrations.

### Rehearsal record

| Date (UTC) | Where                                       | Rows               | Backup        | Restore | Result                                                       |
| ---------- | ------------------------------------------- | ------------------ | ------------- | ------- | ------------------------------------------------------------ |
| 2026-12-20 | Cloud build machine, local Postgres 16, CLI | 2,188 in 46 tables | 0.9 s, 205 KB | 1.2 s   | Every count matched; signed in, five screens showed the data |

The automated rehearsal (`tests/integration/backup-restore.test.ts`) runs in CI on every push: it
backs up two owners' data, restores into an empty database (`sage_restore_test`) and compares every
row of every table exactly, then checks that a non-empty target, a wrong key and a changed byte are
refused with nothing written.
