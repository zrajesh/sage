/** Verifies the test database is reachable and has pgvector before integration tests run. */
import { createTestPool } from "./test-db";

export async function setup(): Promise<void> {
  const pool = createTestPool();
  try {
    await pool.query("create extension if not exists vector");
  } finally {
    await pool.end();
  }
}
