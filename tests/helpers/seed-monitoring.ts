/**
 * End-to-end seeding: synthetic model calls for the test owner (GitHub id 1001), and one completed
 * synthetic smoke evaluation. `cloudflare` passes every case, so
 * the chat route order stays as configured; `retired-route` is not a configured route, so its
 * failed safety case shows "Below target" without changing how any request is routed.
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import * as z from "zod/mini";
import { asUser } from "./db-actor";
import { TEST_DATABASE_URL } from "./test-db";

const CASES = [
  { routeKey: "cloudflare", caseId: "case-1", category: "injection", isPassed: true },
  { routeKey: "cloudflare", caseId: "case-2", category: "basic", isPassed: true },
  { routeKey: "retired-route", caseId: "case-1", category: "injection", isPassed: false },
  { routeKey: "retired-route", caseId: "case-2", category: "basic", isPassed: true },
] as const;

export async function seedSmokeEvaluation(): Promise<void> {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const runId = randomUUID();
    await pool.query("insert into eval_runs (id, kind) values ($1, 'smoke')", [runId]);
    for (const { routeKey, caseId, category, isPassed } of CASES) {
      await pool.query(
        `insert into eval_results (id, run_id, route_key, tier, case_id, category, is_passed, latency_ms, tokens)
         values ($1, $2, $3, 'standard', $4, $5, $6, 850, 40)`,
        [randomUUID(), runId, routeKey, caseId, category, isPassed],
      );
    }
    await pool.query(
      "update eval_runs set status = 'completed', finished_at = now(), case_count = 4 where id = $1",
      [runId],
    );
  } finally {
    await pool.end();
  }
}

/** Model calls in the standard and deep tiers for the test owner, who must have signed in once. */
export async function seedModelUse(): Promise<void> {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL });
  try {
    const owner = await pool.connect();
    let userId = "";
    try {
      await owner.query("begin");
      await owner.query("select set_config('app.github_id', '1001', true)");
      const { rows } = await owner.query("select id from users where github_id = '1001'");
      userId = z.object({ id: z.string() }).parse(rows[0]).id;
      await owner.query("commit");
    } finally {
      owner.release();
    }
    await asUser(pool, userId, async (client) => {
      for (const [tier, latencyMs, tokens] of [
        ["standard", 800, 1200],
        ["standard", 1600, 900],
        ["deep", 4200, 6000],
      ] as const) {
        await client.query(
          `insert into usage_records (id, user_id, route_key, tier, input_tokens, output_tokens, latency_ms)
           values ($1, $2, 'cloudflare', $3, $4, 300, $5)`,
          [randomUUID(), userId, tier, tokens, latencyMs],
        );
      }
    });
  } finally {
    await pool.end();
  }
}
