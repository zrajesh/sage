/**
 * Reads which tables a backup holds and the order they restore in, from the live schema, so a new
 * table is backed up without a code change. Responsibility: catalog queries and dependency order.
 * Public: readCatalog, orderTables, type BackupTable, SKIPPED_TABLES.
 */
import type { Tx } from "@/server/platform/db/tx";

/**
 * Short-lived records with no value after a restore (they only stop repeats and bursts), and the
 * list of stored backups, whose files belong to the old file store (ADR-151).
 */
export const SKIPPED_TABLES: readonly string[] = [
  "idempotency_keys",
  "rate_limit_buckets",
  "backups",
];

export type BackupTable = {
  name: string;
  /** Rows belong to an owner: read and written with that owner set for row-level security. */
  owned: boolean;
  /** Columns that may be written (generated columns are rebuilt by the database). */
  columns: string[];
  /** Pairs [column, referenced column] of foreign keys from the table to itself. */
  selfReferences: [string, string][];
};

type Edge = { from: string; to: string };

/** Tables in an order where every referenced table comes first. Throws on a cycle. */
export function orderTables<T extends { name: string }>(tables: readonly T[], edges: Edge[]): T[] {
  const pending = new Map(tables.map((table) => [table.name, table]));
  const ordered: T[] = [];
  while (pending.size > 0) {
    const ready = [...pending.values()].filter(
      ({ name }) => !edges.some(({ from, to }) => from === name && to !== name && pending.has(to)),
    );
    if (ready.length === 0) {
      throw new Error(`Foreign keys form a cycle among: ${[...pending.keys()].join(", ")}`);
    }
    for (const table of ready) {
      ordered.push(table);
      pending.delete(table.name);
    }
  }
  return ordered;
}

type ColumnRow = { table_name: string; column_name: string };
type KeyRow = { from: string; to: string; columns: string[]; referenced: string[] };

export async function readCatalog(tx: Tx): Promise<BackupTable[]> {
  const columns = await tx<ColumnRow[]>`
    select c.table_name, c.column_name from information_schema.columns c
    join information_schema.tables t using (table_schema, table_name)
    where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.is_generated = 'NEVER'
    order by c.table_name, c.ordinal_position`;
  const keys = await tx<KeyRow[]>`
    select conrelid::regclass::text as "from", confrelid::regclass::text as "to",
      array(select attname::text from unnest(conkey) with ordinality k(n, i)
        join pg_attribute on attrelid = conrelid and attnum = k.n order by k.i) as columns,
      array(select attname::text from unnest(confkey) with ordinality k(n, i)
        join pg_attribute on attrelid = confrelid and attnum = k.n order by k.i) as referenced
    from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace`;
  const byTable = new Map<string, string[]>();
  for (const { table_name: table, column_name: column } of columns) {
    byTable.set(table, [...(byTable.get(table) ?? []), column]);
  }
  const tables = [...byTable]
    .filter(([name]) => !SKIPPED_TABLES.includes(name))
    .map(([name, names]) => ({
      name,
      owned: name === "users" || names.includes("user_id"),
      columns: names,
      selfReferences: keys
        .filter(({ from, to }) => from === name && to === name)
        .flatMap(({ columns: own, referenced }) =>
          own.flatMap((column, index): [string, string][] =>
            column === referenced[index] ? [] : [[column, referenced[index] ?? column]],
          ),
        ),
    }));
  return orderTables(tables, keys);
}
