/**
 * End-to-end seeding: one synthetic background run waiting for model quota (or, with error code
 * "rate_limited", for a connected service's limit, ADR-122) for the test owner (GitHub id 1001).
 * Its workflow record is due only at `resumeAt`, so the app leaves it alone. Returns the run's id.
 */
import * as z from "zod/mini";
import { withTestOwner } from "./seed-dead-letter";

export async function seedWaitingRun(
  resumeAt: Date,
  errorCode: "rate_limited" | null = null,
): Promise<string> {
  return await withTestOwner(async (client) => {
    const { rows } = await client.query(
      `with run as (
         insert into agent_runs (id, user_id, status, driver, resume_at, error_code, state)
         values (gen_random_uuid(), current_setting('app.user_id')::uuid, 'awaiting_quota',
           'workflow', $1, $2, '{}'::jsonb)
         returning id, user_id)
       insert into workflow_records (id, user_id, kind, subject_id, input, next_attempt_at)
       select gen_random_uuid(), user_id, 'agent_run', id, jsonb_build_object('runId', id), $1
       from run
       returning subject_id as id`,
      [resumeAt, errorCode],
    );
    return z.object({ id: z.string() }).parse(rows[0]).id;
  });
}
