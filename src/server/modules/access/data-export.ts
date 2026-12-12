/**
 * Data export (ACC-5; ADR-097): every exported owner table as JSON, the original uploaded files,
 * and a manifest, in one ZIP archive. Rows are read in a single read-only snapshot under the
 * owner's row-level security, with an explicit owner filter as well. The export itself is audited.
 * Public: buildDataExport.
 */
import { uuidv7 } from "@/server/platform/db/ids";
import type { Db, Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import type { FileStore } from "@/server/platform/files/types";
import { zipFiles, type ZipEntry } from "@/server/platform/files/zip";
import { EXPORT_TABLES, LEFT_OUT_TABLES, type ExportTable } from "./data-tables";

export const EXPORT_FORMAT_VERSION = 1;

type Row = Record<string, unknown>;
type StoredFile = { id: string; document_id: string; storage_key: string; file_name: string };

/** Byte columns (hashes) become hex text so the JSON stays readable and loss-free. */
function jsonValue(_key: string, value: unknown): unknown {
  return value instanceof Uint8Array ? Buffer.from(value).toString("hex") : value;
}

function withoutColumns(rows: readonly Row[], omit: readonly string[]): Row[] {
  if (omit.length === 0) return [...rows];
  return rows.map((row) =>
    Object.fromEntries(Object.entries(row).filter(([column]) => !omit.includes(column))),
  );
}

async function readTable(tx: Tx, input: { table: ExportTable; userId: string }): Promise<Row[]> {
  const { table, userId } = input;
  const { name, omit = [] } = table;
  // Table names come from the fixed list above, never from input.
  const rows = await tx<Row[]>`select * from ${tx(name)} where user_id = ${userId} order by 1`;
  return withoutColumns(rows, omit);
}

/** Control characters and characters that mean a folder or are refused by common systems. */
const UNSAFE_CHARS = /[\p{Cc}/\\:*?"<>|]/gu;

/** Archive-safe file name: no folders, no control characters, bounded length. */
export function safeFileName(name: string): string {
  const cleaned = name.replace(UNSAFE_CHARS, "_").replace(/^\.+/u, "_").trim().slice(0, 120);
  return cleaned === "" ? "file" : cleaned;
}

type Snapshot = { user: Row[]; tables: Map<string, Row[]>; files: StoredFile[] };

async function readSnapshot(sql: Db, userId: string): Promise<Snapshot> {
  return await sql.begin("isolation level repeatable read read only", async (tx) => {
    await tx`select set_config('app.user_id', ${userId}, true)`;
    const user = await tx<Row[]>`select id, login, created_at from users where id = ${userId}`;
    const tables = new Map<string, Row[]>();
    for (const table of EXPORT_TABLES) {
      tables.set(table.name, await readTable(tx, { table, userId }));
    }
    const files = await tx<StoredFile[]>`
      select id, document_id, storage_key, file_name from document_versions
      where user_id = ${userId} order by id`;
    return { user, tables, files };
  });
}

async function fileEntries(files: FileStore, stored: readonly StoredFile[]): Promise<ZipEntry[]> {
  const entries: ZipEntry[] = [];
  for (const { id, storage_key: key, file_name: fileName } of stored) {
    const bytes = await files.get(key);
    if (bytes !== undefined) {
      entries.push({ name: `files/${id}/${safeFileName(fileName)}`, bytes });
    }
  }
  return entries;
}

export async function buildDataExport(input: {
  db: Db;
  files: FileStore;
  userId: string;
  now: Date;
}): Promise<{ archive: Uint8Array<ArrayBuffer>; fileName: string }> {
  const { db, files, userId, now } = input;
  await withOwner(db, userId, async (tx) => {
    await tx`insert into audit_logs (id, user_id, actor, action, target, details)
      values (${uuidv7()}, ${userId}, 'owner', 'data.exported', 'account', ${tx.json({})})`;
  });
  const { user, tables, files: stored } = await readSnapshot(db, userId);
  const encoder = new TextEncoder();
  const json = (value: unknown) => encoder.encode(`${JSON.stringify(value, jsonValue, 2)}\n`);
  const fileItems = await fileEntries(files, stored);
  const manifest = {
    format: "sage-export",
    version: EXPORT_FORMAT_VERSION,
    exportedAt: now.toISOString(),
    tables: Object.fromEntries([...tables].map(([name, rows]) => [name, rows.length])),
    files: fileItems.length,
    leftOut: LEFT_OUT_TABLES,
  };
  const entries: ZipEntry[] = [
    { name: "manifest.json", bytes: json(manifest) },
    { name: "data/account.json", bytes: json(user) },
    ...[...tables].map(([name, rows]) => ({ name: `data/${name}.json`, bytes: json(rows) })),
    ...fileItems,
  ];
  const day = now.toISOString().slice(0, 10);
  return { archive: zipFiles(entries, now), fileName: `sage-export-${day}.zip` };
}
