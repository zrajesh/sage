/**
 * Backup and restore from the owner's computer (runbook: docs/delivery/runbooks.md).
 *   pnpm backup:create <file>   reads DATABASE_URL, writes a sealed backup to <file>
 *   pnpm backup:restore <file>  migrates the empty DATABASE_URL, then restores <file> into it
 * Both need BACKUP_KEY. A restore migrates with DATABASE_MIGRATION_URL when it is set.
 */
import { runBackupCommand } from "../src/server/platform/backup/cli";

const [command, file] = process.argv.slice(2);
const { DATABASE_URL: databaseUrl, DATABASE_MIGRATION_URL, BACKUP_KEY: key } = process.env;
const migrationUrl = DATABASE_MIGRATION_URL ?? databaseUrl;
const valid = command === "create" || command === "restore";
if (!databaseUrl || !migrationUrl || !key || !file || !valid) {
  throw new Error("Usage: DATABASE_URL=... BACKUP_KEY=... pnpm backup:<create|restore> <file>");
}
process.stdout.write(
  `${await runBackupCommand({ command, file, databaseUrl, migrationUrl, key })}\n`,
);
