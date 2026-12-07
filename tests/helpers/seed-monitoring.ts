/**
 * End-to-end seeding: one completed synthetic smoke evaluation. `cloudflare` passes every case, so
 * the chat route order stays as configured; `retired-route` is not a configured route, so its
 * failed safety case shows "Below target" without changing how any request is routed.
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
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
