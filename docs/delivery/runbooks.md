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

**Download a copy every month.** A backup kept with the same host is lost with the hosting account,
so keep one elsewhere too: Settings, Data, "Download backup" saves the newest sealed file. Sage
records each download and, 30 days after the last one (or after the account started, if there was
none), sends a "Backup download reminder" notification, then another every 30 days until you
download again (ADR-152). Store the file away from the hosting account, apart from `BACKUP_KEY`.

**Deletion and backups.** Deleting a data category in Settings leaves it in the stored backups until
they age out (at most 5 weeks). Deleting the account removes every stored backup at once (ADR-154);
copies you downloaded are yours to destroy.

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
5. Connected accounts keep working only if the key that sealed them (`ENCRYPTION_KEY`, or
   `ENCRYPTION_KEY_PREVIOUS` during a rotation, section 2) is still configured; otherwise reconnect
   them in Settings, Integrations.

### Rehearsal record

| Date (UTC) | Where                                       | Rows               | Backup        | Restore | Result                                                       |
| ---------- | ------------------------------------------- | ------------------ | ------------- | ------- | ------------------------------------------------------------ |
| 2026-12-20 | Cloud build machine, local Postgres 16, CLI | 2,188 in 46 tables | 0.9 s, 205 KB | 1.2 s   | Every count matched; signed in, five screens showed the data |

The automated rehearsal (`tests/integration/backup-restore.test.ts`) runs in CI on every push: it
backs up two owners' data, restores into an empty database (`sage_restore_test`) and compares every
row of every table exactly, then checks that a non-empty target, a wrong key and a changed byte are
refused with nothing written.

## 2. Rotating secrets

Rotate a secret when it may have leaked (shown on screen, pasted somewhere, a laptop lost), when a
provider asks, and once a year for the core secrets. Secrets live only in the hosting platform's
environment settings (architecture 06 section 5); production, preview and local development each
have their own. For each one: make the new value, set it in the production environment, redeploy,
check, then revoke the old value at its source. Generate core secrets with
`openssl rand -base64 48` (at least 32 characters; the deployment refuses shorter ones).

### Core secrets

| Secret                  | What it protects                                                                 | Steps and effect                                                                                                                                                                                                                                                                                               |
| ----------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_SECRET`           | Signs the short-lived sign-in state and PKCE verifier (sessions are server-side) | Replace and redeploy. A sign-in started before the redeploy fails once; start it again. Sessions stay valid. To end every session as well, choose "Sign out other sessions" in Settings, Sessions and security.                                                                                                |
| `ENCRYPTION_KEY`        | Seals connected-account tokens and MCP credentials (AES-256-GCM, ADR-056)        | Versioned, see below. Never replace it without the steps: credentials sealed with a key that is gone can no longer be opened, and each integration then asks to be reconnected.                                                                                                                                |
| `BACKUP_KEY`            | Seals every backup (ADR-150)                                                     | Store the old key next to the backups it sealed: they open only with it. Set the new key and redeploy; the next daily backup uses it. Keep the old key until the last backup sealed with it is gone from the file store (5 weeks) and every downloaded copy sealed with it has been replaced, then destroy it. |
| `CRON_SECRET`           | The platform's call to `/api/v1/cron/daily`                                      | Set the new value in the environment and redeploy (the platform cron sends the variable it holds). Check the next day that `backup.taken` appears in the logs; without a cron call the hourly nudges still run the daily work.                                                                                 |
| Database role passwords | `DATABASE_URL` (application role) and `DATABASE_MIGRATION_URL` (owner role)      | Set a new password on the role in the database provider, update the connection string, redeploy. Requests during the switch fail with 503 (the screens offer Try again). Rotate the owner role the same way; it is used only by migrations and restores.                                                       |
| `ALLOWED_GITHUB_ID`     | Not a secret (the owner's numeric GitHub account ID)                             | Change only to move Sage to another GitHub account.                                                                                                                                                                                                                                                            |

### Rotating `ENCRYPTION_KEY` (ADR-153)

1. Note the current `ENCRYPTION_KEY_VERSION` (unset means 1).
2. In the production environment set `ENCRYPTION_KEY_PREVIOUS` to the current key,
   `ENCRYPTION_KEY` to a new key, and `ENCRYPTION_KEY_VERSION` to the old version plus one. Redeploy.
   New credentials are sealed with the new key; old ones still open with the previous key.
3. Re-seal the stored credentials. The daily job does it by itself (look for `credentials.resealed`
   in the logs), or run it at once from your computer:

   ```sh
   DATABASE_URL='<application role connection string>' ENCRYPTION_KEY='<new key>'    ENCRYPTION_KEY_VERSION=<new version> ENCRYPTION_KEY_PREVIOUS='<old key>' pnpm secrets:reseal
   ```

   It prints how many credentials were re-sealed and how many could not be opened. A credential
   that cannot be opened was sealed with a key that is already gone: reconnect that integration in
   Settings, Integrations. Running it again changes nothing.

4. When the count of credentials still to re-seal is 0, remove `ENCRYPTION_KEY_PREVIOUS` and redeploy.
   Keep the version number. Destroy the old key.

A backup taken before step 3 holds credentials sealed with the old key: after restoring it, run step
3 with the old key as `ENCRYPTION_KEY_PREVIOUS`, or reconnect the integrations.

### Provider keys and tokens

Each is optional: without it the feature runs against its simulator (development) or is off.

| Secret                                  | Where to rotate                                       | Effect of the switch                                                                                                                                  |
| --------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GITHUB_OAUTH_CLIENT_SECRET`            | GitHub, Developer settings, the OAuth app: new secret | Generate the new secret, set it, redeploy, sign in once, then delete the old secret. Connected accounts keep their tokens.                            |
| `GITHUB_WEBHOOK_SECRET`                 | The repository or app webhook settings                | Set the same new value on GitHub and in the environment, then redeploy. Deliveries in between are refused (401) and GitHub shows them for redelivery. |
| `GOOGLE_CLIENT_SECRET`                  | Google Cloud console, the OAuth client: add a secret  | Add the second secret, set it, redeploy, check one Google sync, then disable the old secret.                                                          |
| `GROQ_API_KEY`, `GEMINI_API_KEY`        | The provider's API key page                           | Create a key, set it, redeploy, revoke the old one. Model calls in flight finish or retry on the fallback route.                                      |
| `CLOUDFLARE_AI_TOKEN`                   | Cloudflare dashboard, API tokens (Workers AI read)    | As above.                                                                                                                                             |
| `PAID_LLM_API_KEY`                      | The paid provider's console                           | As above; the monthly cap stays in the environment.                                                                                                   |
| `TAVILY_API_KEY`                        | Tavily dashboard                                      | As above. Research and search use the next key from the redeploy on.                                                                                  |
| `RESEND_API_KEY`                        | Resend dashboard, API keys                            | As above. Send a test notification afterwards (notification settings).                                                                                |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Generate a new VAPID key pair with any Web Push tool  | Set both, redeploy. Existing push subscriptions belong to the old key: turn push off and on again on each device (notification settings, push card).  |
| `BLOB_READ_WRITE_TOKEN`                 | The hosting platform's storage settings               | Create a new token for the same store, set it, redeploy, delete the old token. Stored files and backups stay where they are.                          |
| `SENTRY_DSN`                            | Sentry project, Client keys                           | Create a new key, set it, redeploy, disable the old key.                                                                                              |

After any rotation, open Settings and Integrations once and check the deployment logs for
`config_invalid` (a missing or short variable; the log names the variable, never its value).
