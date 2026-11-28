import { afterAll, describe, expect, it } from "vitest";
import { createTestPool } from "../helpers/test-db";

const pool = createTestPool();
afterAll(() => pool.end());

describe("test database", () => {
  it("has the pgvector extension and can compare vectors", async () => {
    const { rows } = await pool.query<{ distance: number }>(
      "select '[1,2,3]'::vector <-> '[1,2,4]'::vector as distance",
    );
    expect(rows[0]?.distance).toBe(1);
  });
});
