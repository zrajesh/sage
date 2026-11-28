/** Test database helper. Responsibility: connect to the disposable Postgres used by integration tests. */
import pg from "pg";

// Passwordless local role for a disposable database (trust auth on localhost only).
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://sage@localhost:5432/sage_test";

export function createTestPool(): pg.Pool {
  return new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 4 });
}
