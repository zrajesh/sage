/**
 * Queries behind event and condition triggers (AUT-1, ADR-113, ADR-114, ADR-116): what the owner's
 * projects, tasks, failures and GitHub events say, read in the owner's transaction.
 * Public: hasInactiveProject, hasOverdueTask, countFailuresSince, countWebhookHoursSince,
 * openTaskDueDates.
 */
import type { Tx } from "@/server/platform/db/tx";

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
