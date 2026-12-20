/**
 * The shared pool stops a statement after 5 s (architecture 02, audit B6), and the backup's
 * transaction raises the limit for its own whole-table reads.
 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", "http://localhost:3000");
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");

const { getDb } = await import("@/server/platform/db/client");
const db = getDb();

afterAll(async () => {
  await db.end();
});

describe("statement timeout on the shared pool", () => {
  it("is 5 s on every connection and ends a statement that runs longer", async () => {
    const [row] = await db<{ statement_timeout: string }[]>`show statement_timeout`;
    expect(row?.statement_timeout).toBe("5s");
    // Same mechanism, shortened so the test stays fast: the database cancels the statement.
    const slow = db.begin(async (tx) => {
      await tx`select set_config('statement_timeout', '50', true)`;
      await tx`select pg_sleep(1)`;
    });
    await expect(slow).rejects.toMatchObject({ code: "57014" });
  });
});
