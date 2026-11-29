/**
 * End-to-end global setup. Responsibility: start each run from an empty disposable test database
 * (no owners, documents or rate-limit buckets), so results do not depend on earlier runs: a
 * growing pile of documents makes simulated-embedding collisions likely, and earlier uploads in
 * the same window would hit the upload limit. The limits and search rules themselves are unchanged.
 */
import { createTestPool } from "./test-db";

export default async function setup(): Promise<void> {
  const pool = createTestPool();
  try {
    await pool.query("truncate users cascade");
    await pool.query("delete from rate_limit_buckets");
  } catch (error) {
    // A fresh database has no tables until the app migrates it; nothing to clear then.
    if (!(error instanceof Error && error.message.includes("does not exist"))) throw error;
  } finally {
    await pool.end();
  }
}
