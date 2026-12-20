/**
 * The owner's backup commands (runbook: docs/delivery/runbooks.md), kept here so the script stays
 * free of the database driver. Prints table counts only, never row content.
 * Public: runBackupCommand.
 */
import { readFile, writeFile } from "node:fs/promises";
import postgres from "postgres";
import { runMigrations } from "@/server/platform/db/migrate";
import { createBackup } from "./create";
import { restoreBackup } from "./restore";

type Command = {
  command: "create" | "restore";
  file: string;
  databaseUrl: string;
  /** Owner role for the schema migrations before a restore; the rows go in as the app role. */
  migrationUrl: string;
  key: string;
};

function counts(tables: Record<string, number>): string {
  return Object.entries(tables)
    .map(([name, count]) => `  ${name}: ${count}`)
    .join("\n");
}

/** Runs one command and returns the text to print. */
export async function runBackupCommand(input: Command): Promise<string> {
  const { command, file, databaseUrl, migrationUrl, key } = input;
  if (command === "restore") await runMigrations(migrationUrl);
  const db = postgres(databaseUrl, { max: 1, onnotice: () => undefined });
  try {
    if (command === "create") {
      const { archive, header } = await createBackup({ db, key, now: new Date() });
      await writeFile(file, archive, { mode: 0o600 });
      return `Backup written (${archive.length} bytes)\n${counts(header.tables)}`;
    }
    const sealed = await readFile(file);
    const { restored, header } = await restoreBackup({ db, key, sealed });
    return `Restored the backup taken at ${header.createdAt}\n${counts(restored)}`;
  } finally {
    await db.end();
  }
}
