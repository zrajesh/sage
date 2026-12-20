/**
 * Creates a full logical backup (architecture 07, section 7): every table except short-lived ones,
 * all columns, read in one repeatable-read snapshot, each owner's rows read with that owner set for
 * row-level security. The result is one sealed archive (archive.ts); its plain JSON-lines body is a
 * header line, then chunks of at most CHUNK_ROWS rows of one table and one owner, in restore order.
 * Public: createBackup, BACKUP_FORMAT, BACKUP_VERSION, CHUNK_ROWS, sortForSelfReferences,
 * type BackupHeader, type BackupChunk.
 */
import type { Db, Tx } from "@/server/platform/db/tx";
import { sealBackup } from "./archive";
import { readCatalog, type BackupTable } from "./catalog";

export const BACKUP_FORMAT = "sage-backup";
export const BACKUP_VERSION = 1;
export const CHUNK_ROWS = 200;

type Row = Record<string, unknown>;

export type BackupHeader = {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: string;
  /** The last schema migration applied when the backup was taken. */
  migration: { hash: string; createdAt: number; count: number };
  tables: Record<string, number>;
};

export type BackupChunk = { table: string; owner: string | null; rows: Row[] };

/** Orders rows so a row another row of the same table refers to is written first. */
export function sortForSelfReferences(rows: readonly Row[], refs: [string, string][]): Row[] {
  if (refs.length === 0) return [...rows];
  const written = new Set<string>();
  const pending = [...rows];
  const ordered: Row[] = [];
  const keyOf = (target: string, value: unknown) => `${target}:${JSON.stringify(value)}`;
  const ready = (row: Row) =>
    refs.every(([column, target]) => {
      const value = row[column];
      return value === null || value === undefined || written.has(keyOf(target, value));
    });
  while (pending.length > 0) {
    const index = pending.findIndex(ready);
    if (index === -1) throw new Error("Rows refer to each other in a cycle");
    const row = pending.splice(index, 1)[0] ?? {};
    ordered.push(row);
    for (const [, target] of refs) written.add(keyOf(target, row[target]));
  }
  return ordered;
}

async function readRows(
  tx: Tx,
  input: { table: BackupTable; owner: string | null },
): Promise<Row[]> {
  const { table, owner } = input;
  const { name, columns } = table;
  await tx`select set_config('app.user_id', ${owner ?? ""}, true)`;
  const ownerColumn = name === "users" ? "id" : "user_id";
  // Table and column names come from the catalog, never from input.
  // to_jsonb writes each value in Postgres's own text form (bytes as hex, vectors, time zones), which
  // the restore's record parsing reads back unchanged.
  const found =
    owner === null
      ? await tx<{ row: Row }[]>`select to_jsonb(t) as row from (
          select ${tx(columns)} from ${tx(name)} order by 1) t`
      : await tx<{ row: Row }[]>`select to_jsonb(t) as row from (
          select ${tx(columns)} from ${tx(name)} where ${tx(ownerColumn)} = ${owner} order by 1) t`;
  return sortForSelfReferences(
    found.map(({ row }) => row),
    table.selfReferences,
  );
}

async function readMigration(tx: Tx): Promise<BackupHeader["migration"]> {
  const [last] = await tx<{ hash: string; created_at: string; count: string }[]>`
    select hash, created_at, (select count(*) from drizzle.__drizzle_migrations) as count
    from drizzle.__drizzle_migrations order by created_at desc limit 1`;
  if (last === undefined) throw new Error("The database has no migrations applied");
  const { hash, created_at: createdAt, count } = last;
  return { hash, createdAt: Number(createdAt), count: Number(count) };
}

function chunked(input: { table: string; owner: string | null; rows: Row[] }): BackupChunk[] {
  const { table, owner, rows } = input;
  const chunks: BackupChunk[] = [];
  for (let start = 0; start < rows.length; start += CHUNK_ROWS) {
    chunks.push({ table, owner, rows: rows.slice(start, start + CHUNK_ROWS) });
  }
  return chunks;
}

const BACKUP_STATEMENT_TIMEOUT_MS = 120_000;

async function readAll(
  tx: Tx,
): Promise<{ migration: BackupHeader["migration"]; chunks: BackupChunk[] }> {
  // Whole-table reads may take longer than the pool's 5 s statement limit (db/client.ts).
  await tx`select set_config('statement_timeout', ${String(BACKUP_STATEMENT_TIMEOUT_MS)}, true)`;
  await tx`select set_config('app.reconciler', 'on', true)`;
  const owners = (await tx<{ id: string }[]>`select id from users order by id`).map(({ id }) => id);
  await tx`select set_config('app.reconciler', '', true)`;
  const migration = await readMigration(tx);
  const chunks: BackupChunk[] = [];
  for (const table of await readCatalog(tx)) {
    const { owned, name } = table;
    for (const owner of owned ? owners : [null]) {
      chunks.push(...chunked({ table: name, owner, rows: await readRows(tx, { table, owner }) }));
    }
  }
  return { migration, chunks };
}

/** Reads the whole database and returns the sealed archive with its header. */
export async function createBackup(input: {
  db: Db;
  key: string;
  now: Date;
}): Promise<{ archive: Buffer; header: BackupHeader }> {
  const { db, key, now } = input;
  const { migration, chunks } = await db.begin(
    "isolation level repeatable read read only",
    readAll,
  );
  const tables: Record<string, number> = {};
  for (const { table, rows } of chunks) tables[table] = (tables[table] ?? 0) + rows.length;
  const header: BackupHeader = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: now.toISOString(),
    migration,
    tables,
  };
  const lines = [header, ...chunks].map((line) => JSON.stringify(line));
  const plaintext = Buffer.from(`${lines.join("\n")}\n`, "utf8");
  return { archive: sealBackup({ key, plaintext }), header };
}
