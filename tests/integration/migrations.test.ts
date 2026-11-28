import { afterAll, describe, expect, it } from "vitest";
import { runMigrations } from "@/server/platform/db/migrate";
import { createTestPool, TEST_DATABASE_URL } from "../helpers/test-db";

const pool = createTestPool();
afterAll(() => pool.end());

describe("migrations", () => {
  it("apply to a database and can be applied twice", async () => {
    await runMigrations(TEST_DATABASE_URL);
    await runMigrations(TEST_DATABASE_URL);
    const { rows } = await pool.query<{ extname: string }>(
      "select extname from pg_extension where extname in ('vector','pgcrypto') order by 1",
    );
    expect(rows.map(({ extname }) => extname)).toEqual(["pgcrypto", "vector"]);
  });
});
