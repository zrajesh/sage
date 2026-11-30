/**
 * Automations repository (ADR-043). Responsibility: the SQL for active automations and their runs.
 * Writes run inside the owner's transaction; only `listPlanningOwners` reads across owners, through
 * the read-only reconciler policy that shows active automations alone.
 */
import { uuidv7 } from "@/server/platform/db/ids";
import type { Db, Tx } from "@/server/platform/db/tx";

/** Owners with at least one active automation. Runs in a reconciler transaction. */
export async function listPlanningOwners(db: Db): Promise<string[]> {
  return await db.begin(async (tx) => {
    await tx`select set_config('app.reconciler', 'on', true)`;
    const rows = await tx<{ user_id: string }[]>`
      select distinct user_id from automation_definitions where status = 'active'`;
    return rows.map(({ user_id }) => user_id);
  });
}

export type AutomationRow = { id: string; status: string; trigger: unknown; action: unknown };

export async function listActive(tx: Tx): Promise<AutomationRow[]> {
  return await tx<AutomationRow[]>`
    select id, status, trigger, action from automation_definitions
    where status = 'active' order by created_at`;
}

/** Adds a run for the occurrence unless it exists. Returns the new run's id, or null. */
export async function insertRun(
  tx: Tx,
  run: { userId: string; automationId: string; scheduledFor: Date },
): Promise<string | null> {
  const { userId, automationId, scheduledFor } = run;
  const rows = await tx<{ id: string }[]>`
    insert into automation_runs (id, user_id, automation_id, scheduled_for)
    values (${uuidv7()}, ${userId}, ${automationId}, ${scheduledFor})
    on conflict (automation_id, scheduled_for) do nothing
    returning id`;
  return rows[0]?.id ?? null;
}

export type RunWithAutomation = {
  status: string;
  reason: string;
  scheduled_for: Date;
  automation_id: string;
  automation_status: string;
  trigger: unknown;
  action: unknown;
};

/** The run and its automation, the run locked until the transaction ends. */
export async function lockRun(tx: Tx, runId: string): Promise<RunWithAutomation | undefined> {
  const rows = await tx<RunWithAutomation[]>`
    select r.status, r.reason, r.scheduled_for, r.automation_id,
           a.status as automation_status, a.trigger, a.action
    from automation_runs r join automation_definitions a on a.id = r.automation_id
    where r.id = ${runId}
    for update of r`;
  return rows[0];
}

export async function finishRun(
  tx: Tx,
  runId: string,
  outcome: { status: "completed" | "skipped"; outcomeCode: string | null; resultId: string | null },
): Promise<void> {
  const { status, outcomeCode, resultId } = outcome;
  await tx`
    update automation_runs
    set status = ${status}, outcome_code = ${outcomeCode}, result_id = ${resultId},
        started_at = coalesce(started_at, now()), finished_at = now(), updated_at = now()
    where id = ${runId}`;
}

export async function clearFailures(tx: Tx, automationId: string): Promise<void> {
  await tx`
    update automation_definitions set consecutive_failures = 0
    where id = ${automationId} and consecutive_failures <> 0`;
}
