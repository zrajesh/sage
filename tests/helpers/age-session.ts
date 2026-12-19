/**
 * End-to-end helper: moves one browser session's sign-in time back, so the recent sign-in rule
 * (ADR-097, ADR-137) applies to it. Only the session behind `token` changes; other specs keep theirs.
 */
import { createHash } from "node:crypto";
import pg from "pg";
import * as z from "zod/mini";
import { asUser } from "./db-actor";
import { TEST_DATABASE_URL } from "./test-db";

export async function ageSession(token: string, minutes: number): Promise<void> {
  const hash = createHash("sha256").update(token).digest();
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const client = await pool.connect();
    let userId = "";
    try {
      await client.query("begin");
      await client.query("select set_config('app.github_id', '1001', true)");
      const { rows } = await client.query("select id from users where github_id = '1001'");
      userId = z.object({ id: z.string() }).parse(rows[0]).id;
      await client.query("commit");
    } finally {
      client.release();
    }
    const updated = await asUser(pool, userId, (tx) =>
      tx.query(
        "update sessions set created_at = now() - make_interval(mins => $2) where token_hash = $1",
        [hash, minutes],
      ),
    );
    if (updated.rowCount !== 1) throw new Error("session not found");
  } finally {
    await pool.end();
  }
}
