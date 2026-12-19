/**
 * End-to-end seeding: puts one synthetic pending approval, on a new queued run, in front of the
 * test owner (GitHub id 1001). Returns the run's id.
 */
import pg from "pg";
import * as z from "zod/mini";
import { asUser } from "./db-actor";
import { TEST_DATABASE_URL } from "./test-db";

export async function seedApproval(input: {
  target: string;
  toolId?: string;
  /** Tools whose untrusted output the run had read before asking. */
  untrustedSources?: string[];
  /** Of those, the tools whose output screening flagged. */
  flaggedSources?: string[];
}): Promise<string> {
  const { target, toolId = "email.send", untrustedSources = [], flaggedSources = [] } = input;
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
    return await asUser(pool, userId, async (client) => {
      const run = await client.query(
        "insert into agent_runs (id, user_id) values (gen_random_uuid(), $1) returning id",
        [userId],
      );
      const runId = z.object({ id: z.string() }).parse(run.rows[0]).id;
      await client.query(
        `insert into approval_requests (id, user_id, run_id, tool_id, target, input, action_hash, risk, untrusted_sources, flagged_sources, expires_at)
         values (gen_random_uuid(), $1, $2, $3, $4, '{"subject":"Synthetic"}', '\\x01', 'high', $5, $6, now() + interval '10 minutes')`,
        [userId, runId, toolId, target, untrustedSources, flaggedSources],
      );
      return runId;
    });
  } finally {
    await pool.end();
  }
}
