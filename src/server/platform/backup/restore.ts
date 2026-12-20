/**
 * Restores a sealed backup into an empty, migrated database (architecture 07, section 7). The whole
 * restore is one transaction: a damaged file, a schema mismatch or a failed row leaves the target
 * empty. Rows are written with their owner set for row-level security, so the restore runs as the
 * ordinary application role. Columns added by later migrations keep their defaults.
 * Public: restoreBackup, readBackup, RestoreRefusedError, type RestoreReport.
 */
import * as z from "zod/mini";
import type { Db, Tx } from "@/server/platform/db/tx";
import { openBackup } from "./archive";
import { readCatalog } from "./catalog";
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupHeader } from "./create";

const headerSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  createdAt: z.string(),
  migration: z.object({ hash: z.string(), createdAt: z.number(), count: z.number() }),
  tables: z.record(z.string(), z.number()),
});

const chunkSchema = z.object({
  table: z.string(),
  owner: z.nullable(z.string()),
  rows: z.array(z.record(z.string(), z.json())),
});

type Chunk = z.infer<typeof chunkSchema>;

function parseLine<T>(schema: z.ZodMiniType<T>, line: string | undefined): T {
  try {
    return schema.parse(JSON.parse(line ?? ""));
  } catch {
    throw new RestoreRefusedError("Unknown backup format or version");
  }
}

/** The target or the backup does not allow a restore; nothing was written. */
export class RestoreRefusedError extends Error {
  readonly code = "restore_refused";
}

export type RestoreReport = { header: BackupHeader; restored: Record<string, number> };

/** Opens the archive and parses its header and chunks, checking the format. */
export function readBackup(input: { key: string; sealed: Uint8Array }): {
  header: BackupHeader;
  chunks: Chunk[];
} {
  const [first, ...rest] = openBackup(input).toString("utf8").split("\n").filter(Boolean);
  return {
    header: parseLine(headerSchema, first),
    chunks: rest.map((line) => parseLine(chunkSchema, line)),
  };
}

/** Owned tables are empty when no user exists (their rows refer to a user); the rest are counted. */
async function holdsData(tx: Tx, unowned: readonly string[]): Promise<boolean> {
  await tx`select set_config('app.reconciler', 'on', true)`;
  const [users] = await tx<{ count: string }[]>`select count(*) as count from users`;
  await tx`select set_config('app.reconciler', '', true)`;
  if (Number(users?.count) > 0) return true;
  for (const name of unowned) {
    const [row] = await tx<{ found: boolean }[]>`
      select exists (select 1 from ${tx(name)}) as found`;
    if (row?.found === true) return true;
  }
  return false;
}

async function checkTarget(
  tx: Tx,
  input: { header: BackupHeader; unowned: readonly string[] },
): Promise<void> {
  const { header, unowned } = input;
  const applied = await tx<{ hash: string }[]>`select hash from drizzle.__drizzle_migrations`;
  if (!applied.some(({ hash }) => hash === header.migration.hash)) {
    throw new RestoreRefusedError(
      "The target schema does not include the backup's last migration: run the matching release",
    );
  }
  if (await holdsData(tx, unowned)) {
    throw new RestoreRefusedError("The target database is not empty");
  }
}

async function writeChunk(tx: Tx, input: { chunk: Chunk; columns: Map<string, string[]> }) {
  const { chunk, columns } = input;
  const { table, owner, rows } = chunk;
  const known = columns.get(table);
  if (known === undefined) {
    throw new RestoreRefusedError(`The target schema has no table ${table}`);
  }
  const present = new Set(rows.flatMap((row) => Object.keys(row)));
  const missing = [...present].filter((column) => !known.includes(column));
  if (missing.length > 0) {
    throw new RestoreRefusedError(`The target table ${table} lacks ${missing.join(", ")}`);
  }
  const names = known.filter((column) => present.has(column));
  await tx`select set_config('app.user_id', ${owner ?? ""}, true)`;
  // Names come from the target's catalog; values are parsed by Postgres as the column types.
  await tx`insert into ${tx(table)} (${tx(names)})
    select ${tx(names)} from jsonb_populate_recordset(null::${tx(table)}, ${tx.json(rows)})`;
}

async function countRestored(tx: Tx, chunks: readonly Chunk[]): Promise<Record<string, number>> {
  const restored: Record<string, number> = {};
  const seen = new Set<string>();
  for (const { table, owner } of chunks) {
    const key = `${table}:${owner ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await tx`select set_config('app.user_id', ${owner ?? ""}, true)`;
    const [row] = await tx<{ count: string }[]>`select count(*) as count from ${tx(table)}`;
    restored[table] = (restored[table] ?? 0) + Number(row?.count);
  }
  return restored;
}

/** Restores every row, then checks each table's count against the header before committing. */
export async function restoreBackup(input: {
  db: Db;
  key: string;
  sealed: Uint8Array;
}): Promise<RestoreReport> {
  const { header, chunks } = readBackup(input);
  return await input.db.begin(async (tx) => {
    const catalog = await readCatalog(tx);
    const unowned = catalog.filter(({ owned }) => !owned).map(({ name }) => name);
    await checkTarget(tx, { header, unowned });
    const columns = new Map(catalog.map(({ name, columns: names }) => [name, names]));
    for (const chunk of chunks) await writeChunk(tx, { chunk, columns });
    const restored = await countRestored(tx, chunks);
    for (const [table, expected] of Object.entries(header.tables)) {
      if (restored[table] !== expected) {
        throw new RestoreRefusedError(
          `${table}: restored ${restored[table] ?? 0} of ${expected} rows`,
        );
      }
    }
    return { header, restored };
  });
}
