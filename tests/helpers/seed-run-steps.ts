/**
 * End-to-end seeding: synthetic model steps numbered `from` to `to` for one of the test owner's runs,
 * touching the run so the run detail screen sees that it moved on.
 */
import { withTestOwner } from "./seed-dead-letter";

export async function seedRunSteps(runId: string, range: { from: number; to: number }) {
  const { from, to } = range;
  await withTestOwner(async (client) => {
    await client.query(
      `insert into agent_steps (id, user_id, run_id, sequence, kind, provider, status, input_tokens)
       select gen_random_uuid(), current_setting('app.user_id')::uuid, $1, n, 'model', 'simulated',
         'ok', 10
       from generate_series($2::int, $3::int) as n`,
      [runId, from, to],
    );
    await client.query("update agent_runs set updated_at = now() where id = $1", [runId]);
  });
}
