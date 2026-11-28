/** Test database helper. Responsibility: connect to the disposable Postgres used by integration tests. */
import pg from "pg";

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
