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

/** A run's time and its automation's trigger, read without locking (before a calendar read). */
export async function findRunTrigger(
  tx: Tx,
  runId: string,
): Promise<{ scheduled_for: Date; trigger: unknown } | undefined> {
  const rows = await tx<{ scheduled_for: Date; trigger: unknown }[]>`
    select r.scheduled_for, a.trigger
    from automation_runs r join automation_definitions a on a.id = r.automation_id
    where r.id = ${runId}`;
  return rows[0];
}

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
  outcome: {
    status: "completed" | "skipped" | "failed";
    outcomeCode: string | null;
    resultId: string | null;
  },
): Promise<void> {
  const { status, outcomeCode, resultId } = outcome;
  await tx`
    update automation_runs
    set status = ${status}, outcome_code = ${outcomeCode}, result_id = ${resultId},
        started_at = coalesce(started_at, now()), finished_at = now(), updated_at = now()
    where id = ${runId}`;
}

/**
 * Marks a run whose handed-off work failed (B4): only a completed run changes, so a failure is
 * counted once however often it is reported. Returns the run's automation when it changed.
 */
export async function failHandedOffRun(tx: Tx, runId: string): Promise<string | undefined> {
  const rows = await tx<{ automation_id: string }[]>`
    update automation_runs
    set status = 'failed', outcome_code = 'work_failed', updated_at = now()
    where id = ${runId} and status = 'completed'
    returning automation_id`;
  return rows[0]?.automation_id;
}

export async function clearFailures(tx: Tx, automationId: string): Promise<void> {
  await tx`
    update automation_definitions set consecutive_failures = 0
    where id = ${automationId} and consecutive_failures <> 0`;
}

/**
 * Counts a failed run; the automation pauses itself when `limit` runs in a row have failed (AUT-5).
 * Returns whether this failure paused it.
 */
export async function recordFailure(
  tx: Tx,
  automation: { id: string; limit: number },
): Promise<boolean> {
  const { id, limit } = automation;
  const rows = await tx<{ paused: boolean }[]>`
    update automation_definitions
    set consecutive_failures = consecutive_failures + 1,
        status = case when consecutive_failures + 1 >= ${limit} then 'paused' else status end,
        paused_reason = case when consecutive_failures + 1 >= ${limit}
                             then 'repeated_failures' else paused_reason end,
        updated_at = now()
    where id = ${id}
    returning (status = 'paused' and consecutive_failures = ${limit}) as paused`;
  return rows[0]?.paused ?? false;
}

export type DefinitionRow = {
  id: string;
  name: string;
  status: string;
  trigger: unknown;
  action: unknown;
  consecutive_failures: number;
  paused_reason: string | null;
  created_at: Date;
  updated_at: Date;
  next_run_at: Date | null;
  last_run_status: string | null;
  last_run_at: Date | null;
};

const DEFINITION_COLUMNS = (tx: Tx) => tx`
  a.id, a.name, a.status, a.trigger, a.action, a.consecutive_failures, a.paused_reason,
  a.created_at, a.updated_at,
  (select min(n.scheduled_for) from automation_runs n
    where n.automation_id = a.id and n.status = 'scheduled' and n.scheduled_for >= now()
      and a.status = 'active') as next_run_at,
  l.status as last_run_status, coalesce(l.finished_at, l.scheduled_for) as last_run_at`;

const LAST_RUN = (tx: Tx) => tx`
  left join lateral (
    select r.status, r.finished_at, r.scheduled_for from automation_runs r
    where r.automation_id = a.id and r.status <> 'scheduled'
    order by coalesce(r.finished_at, r.scheduled_for) desc limit 1
  ) l on true`;

export async function listDefinitions(tx: Tx, limit: number): Promise<DefinitionRow[]> {
  return await tx<DefinitionRow[]>`
    select ${DEFINITION_COLUMNS(tx)} from automation_definitions a ${LAST_RUN(tx)}
    order by a.created_at desc, a.id desc limit ${limit}`;
}

export async function findDefinition(tx: Tx, id: string): Promise<DefinitionRow | undefined> {
  const rows = await tx<DefinitionRow[]>`
    select ${DEFINITION_COLUMNS(tx)} from automation_definitions a ${LAST_RUN(tx)}
    where a.id = ${id}`;
  return rows[0];
}

export async function insertDefinition(
  tx: Tx,
  input: { userId: string; name: string; trigger: object; action: object },
): Promise<string> {
  const { userId, name, trigger, action } = input;
  const id = uuidv7();
  await tx`
    insert into automation_definitions (id, user_id, name, trigger, action)
    values (${id}, ${userId}, ${name}, ${tx.json(trigger)}, ${tx.json(action)})`;
  return id;
}

/** Changes the given fields; returns the new status, or null when there is no such automation. */
/**
 * Removes an automation's planned runs that have not started, after its schedule changed: they were
 * planned for the old schedule. Their queued work finds the run gone and ends quietly.
 */
export async function dropPlannedRuns(tx: Tx, automationId: string): Promise<number> {
  const rows = await tx`
    delete from automation_runs
    where automation_id = ${automationId} and status = 'scheduled' and reason = 'schedule'
      and scheduled_for > now()
    returning id`;
  return rows.length;
}

export async function updateDefinition(
  tx: Tx,
  id: string,
  fields: { name: string | null; trigger: object | null; action: object | null },
): Promise<string | null> {
  const { name, trigger, action } = fields;
  const rows = await tx<{ status: string }[]>`
    update automation_definitions
    set name = coalesce(${name}, name),
        trigger = coalesce(${trigger === null ? null : tx.json(trigger)}::jsonb, trigger),
        action = coalesce(${action === null ? null : tx.json(action)}::jsonb, action),
        updated_at = now()
    where id = ${id}
    returning status`;
  return rows[0]?.status ?? null;
}

/** Activating clears the failure count and Sage's pause reason. Returns whether it exists. */
export async function setDefinitionStatus(
  tx: Tx,
  id: string,
  status: "active" | "paused",
): Promise<boolean> {
  const rows = await tx`
    update automation_definitions
    set status = ${status},
        consecutive_failures = case when ${status} = 'active' then 0 else consecutive_failures end,
        paused_reason = null, updated_at = now()
    where id = ${id}
    returning id`;
  return rows.length === 1;
}

export async function deleteDefinition(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx`delete from automation_definitions where id = ${id} returning id`;
  return rows.length === 1;
}

export type RunRow = {
  id: string;
  reason: "schedule" | "test" | "manual";
  status: string;
  outcome_code: string | null;
  scheduled_for: Date;
  finished_at: Date | null;
  result_id: string | null;
};

/** Runs that happened or were decided, newest first; planned future runs are left out. */
export async function listRuns(tx: Tx, automationId: string, limit: number): Promise<RunRow[]> {
  return await tx<RunRow[]>`
    select id, reason, status, outcome_code, scheduled_for, finished_at, result_id
    from automation_runs
    where automation_id = ${automationId} and (status <> 'scheduled' or scheduled_for <= now())
    order by scheduled_for desc, id desc limit ${limit}`;
}

/** Records a test run, finished at once. */
export async function insertTestRun(
  tx: Tx,
  run: { userId: string; automationId: string },
): Promise<string> {
  const { userId, automationId } = run;
  const id = uuidv7();
  await tx`
    insert into automation_runs
      (id, user_id, automation_id, reason, scheduled_for, status, outcome_code, started_at,
       finished_at)
    values (${id}, ${userId}, ${automationId}, 'test', now(), 'completed', 'test_run', now(), now())`;
  return id;
}

/** A run the owner asked for now; it waits for the run workflow like a planned one. */
export async function insertManualRun(
  tx: Tx,
  run: { userId: string; automationId: string },
): Promise<string> {
  const { userId, automationId } = run;
  const id = uuidv7();
  await tx`
    insert into automation_runs (id, user_id, automation_id, reason, scheduled_for)
    values (${id}, ${userId}, ${automationId}, 'manual', clock_timestamp())`;
  return id;
}

export async function findRunStatus(tx: Tx, runId: string): Promise<string | undefined> {
  const rows = await tx<{ status: string }[]>`
    select status from automation_runs where id = ${runId}`;
  return rows[0]?.status;
}

export type PriceWatchRow = { id: string; status: string; action: unknown };

/** The owner's price-watch automations made from one shopping comparison (ADR-078). */
/** Serializes watching one product of one comparison, so a double click makes one watch (B5). */
export async function lockPriceWatch(
  tx: Tx,
  key: { shoppingRunId: string; productKey: string },
): Promise<void> {
  const { shoppingRunId, productKey } = key;
  await tx`select pg_advisory_xact_lock(hashtextextended(${`price_watch:${shoppingRunId}:${productKey}`}, 0))`;
}

export async function listPriceWatches(tx: Tx, shoppingRunId: string): Promise<PriceWatchRow[]> {
  return await tx<PriceWatchRow[]>`
    select id, status, action from automation_definitions
    where action @> ${tx.json({ type: "price_watch", shoppingRunId })}
    order by created_at, id`;
}

/** A run's automation and its stored action, without locking the run. */
export async function findRunAction(
  tx: Tx,
  runId: string,
): Promise<{ automation_id: string; action: unknown } | undefined> {
  const rows = await tx<{ automation_id: string; action: unknown }[]>`
    select r.automation_id, a.action
    from automation_runs r join automation_definitions a on a.id = r.automation_id
    where r.id = ${runId}`;
  return rows[0];
}

/** Whether an active project has had no activity since `before` (AUT-1, ADR-113). */
export async function hasInactiveProject(tx: Tx, before: Date): Promise<boolean> {
  const rows = await tx<{ found: boolean }[]>`
    select exists (
      select 1 from projects where status = 'active' and last_activity_at < ${before}
    ) as found`;
  return rows[0]?.found ?? false;
}

/** Whether an open task was due before `today` (a date in the owner's time zone). */
export async function hasOverdueTask(tx: Tx, today: string): Promise<boolean> {
  const rows = await tx<{ found: boolean }[]>`
    select exists (
      select 1 from tasks
      where status not in ('completed', 'cancelled', 'archived') and due_date < ${today}::date
    ) as found`;
  return rows[0]?.found ?? false;
}

/** Failed agent runs plus background work given up since `since`. */
export async function countFailuresSince(tx: Tx, since: Date): Promise<number> {
  const rows = await tx<{ failures: number }[]>`
    select (
      (select count(*) from agent_runs where status = 'failed' and updated_at >= ${since}) +
      (select count(*) from workflow_records where status = 'dead' and finished_at >= ${since})
    )::int as failures`;
  return rows[0]?.failures ?? 0;
}

/** The number of distinct hours with a GitHub webhook event since `since` (ADR-116). */
export async function countWebhookHoursSince(tx: Tx, since: Date): Promise<number> {
  const rows = await tx<{ hours: number }[]>`
    select count(distinct date_trunc('hour', received_at))::int as hours from webhook_events
    where source = 'github' and received_at >= ${since}`;
  return rows[0]?.hours ?? 0;
}

/** The distinct due dates ("YYYY-MM-DD") of open tasks from `first` to `last`, inclusive. */
export async function openTaskDueDates(tx: Tx, first: string, last: string): Promise<string[]> {
  const rows = await tx<{ due: string }[]>`
    select distinct to_char(due_date, 'YYYY-MM-DD') as due from tasks
    where status not in ('completed', 'cancelled', 'archived')
      and due_date between ${first}::date and ${last}::date
    order by due`;
  return rows.map(({ due }) => due);
}
