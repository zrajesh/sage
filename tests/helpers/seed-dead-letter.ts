/**
 * End-to-end seeding: puts one synthetic dead-letter record (memory extraction for a message that no
 * longer exists, or an agent run whose run is gone) in front of the test owner (GitHub id 1001). `attempts` tells parallel runs apart.
 * Returns the record's id; `deadLetterStatus` reads its status back.
 */
import pg from "pg";
import * as z from "zod/mini";
import { asUser } from "./db-actor";
import { TEST_DATABASE_URL } from "./test-db";

export async function withTestOwner<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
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
    return await asUser(pool, userId, work);
  } finally {
    await pool.end();
  }
}

/** Kinds seeded: memory extraction retries from its input; an agent run needs its run reopened. */
type SeededKind = "memory_extraction" | "agent_run";

export async function seedDeadLetter(
  attempts: number,
  kind: SeededKind = "memory_extraction",
): Promise<string> {
  return await withTestOwner(async (client) => {
    const { rows } = await client.query(
      `insert into workflow_records (id, user_id, kind, subject_id, input, status, attempts,
         max_attempts, last_error_code, finished_at)
       values (gen_random_uuid(), current_setting('app.user_id')::uuid, $2, gen_random_uuid(),
         case when $2 = 'agent_run' then jsonb_build_object('runId', gen_random_uuid())
           else jsonb_build_object('conversationId', gen_random_uuid(), 'messageId', gen_random_uuid())
         end,
         'dead', $1, $1, 'retries_exhausted', now())
       returning id`,
      [attempts, kind],
    );
    return z.object({ id: z.string() }).parse(rows[0]).id;
  });
}

export async function deadLetterStatus(id: string): Promise<string | undefined> {
  return await withTestOwner(async (client) => {
    const { rows } = await client.query("select status from workflow_records where id = $1", [id]);
    return z.optional(z.object({ status: z.string() })).parse(rows[0])?.status;
  });
}
