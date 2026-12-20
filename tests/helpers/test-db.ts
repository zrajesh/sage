/** Test database helper. Responsibility: connect to the disposable Postgres used by integration tests. */
import pg from "pg";
import type { Sql } from "postgres";

// Passwordless local role for a disposable database (trust auth on localhost only).
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://sage@localhost:5432/sage_test";

/** Refuses anything but a local database whose name ends in _test, so a mis-set variable cannot touch real data. */
function assertDisposable(url: string): void {
  const { hostname, pathname } = new URL(url);
  if (!["localhost", "127.0.0.1"].includes(hostname) || !pathname.endsWith("_test")) {
    throw new Error("TEST_DATABASE_URL must point to a local database named *_test");
  }
}

export function createTestPool(): pg.Pool {
  assertDisposable(TEST_DATABASE_URL);
  return new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 4 });
}

/** An empty database for restore rehearsals; created with pgvector by the setup (CI and local). */
export const RESTORE_TEST_DATABASE_URL =
  process.env.RESTORE_TEST_DATABASE_URL ??
  TEST_DATABASE_URL.replace(/\/[^/]+$/u, "/sage_restore_test");

/** Drops every table and the migration record so the database is empty again (pgvector stays). */
export async function resetDatabase(sql: Sql): Promise<void> {
  assertDisposable(RESTORE_TEST_DATABASE_URL);
  await sql`drop schema if exists drizzle cascade`;
  const tables = await sql<{ name: string }[]>`
    select tablename as name from pg_tables where schemaname = 'public'`;
  for (const { name } of tables) await sql`drop table if exists ${sql(name)} cascade`;
  const functions = await sql<{ name: string }[]>`
    select p.oid::regprocedure::text as name from pg_proc p
    left join pg_depend d on d.objid = p.oid and d.deptype = 'e'
    where p.pronamespace = 'public'::regnamespace and d.objid is null`;
  for (const { name } of functions) await sql.unsafe(`drop function if exists ${name} cascade`);
}
