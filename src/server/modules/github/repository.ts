/**
 * GitHub repository (ADR-057). Responsibility: SQL for the repositories the owner chose, the webhook
 * events recorded for them and their audit rows. Public: GrantRow, WebhookEventRow, listGrants,
 * findGrant, saveGrant, deleteGrant, ownersOfRepository, insertWebhookEvent,
 * deleteWebhookEventsBefore, listWebhookEvents, recordAudit.
 */
import { uuidv7 } from "@/server/platform/db/ids";
import type { Db, Tx } from "@/server/platform/db/tx";

export type RepositoryAccess = "read" | "write";

export type GrantRow = { fullName: string; access: RepositoryAccess };

export type WebhookEventKind = "pull_request_opened" | "issue_opened" | "check_failed";

export type WebhookEventRow = {
  id: string;
  kind: WebhookEventKind;
  repository: string;
  number: number | null;
  title: string;
  receivedAt: Date;
};

export async function listGrants(tx: Tx): Promise<GrantRow[]> {
  return await tx<GrantRow[]>`
    select full_name as "fullName", access from github_repositories order by full_name`;
}

export async function findGrant(tx: Tx, fullName: string): Promise<GrantRow | undefined> {
  const rows = await tx<GrantRow[]>`
    select full_name as "fullName", access from github_repositories where full_name = ${fullName}`;
  return rows[0];
}

export async function saveGrant(
  tx: Tx,
  input: { userId: string; fullName: string; access: RepositoryAccess },
): Promise<void> {
  const { userId, fullName, access } = input;
  await tx`
    insert into github_repositories (id, user_id, full_name, access)
    values (${uuidv7()}, ${userId}, ${fullName}, ${access})
    on conflict (user_id, full_name) do update set access = excluded.access, updated_at = now()`;
}

export async function deleteGrant(tx: Tx, fullName: string): Promise<void> {
  await tx`delete from github_repositories where full_name = ${fullName}`;
}

/**
 * Before an owner is known (a signed webhook), finds who chose a repository. Row-level security
 * shows only rows whose name matches the transaction-local setting.
 */
export async function ownersOfRepository(db: Db, fullName: string): Promise<string[]> {
  return await db.begin(async (tx) => {
    await tx`select set_config('app.github_repository', ${fullName}, true)`;
    const rows = await tx<{ userId: string }[]>`
      select user_id as "userId" from github_repositories where full_name = ${fullName}`;
    return rows.map(({ userId }) => userId);
  });
}

/** True when recorded; false when this delivery was already recorded for the owner. */
export async function insertWebhookEvent(
  tx: Tx,
  input: {
    userId: string;
    deliveryId: string;
    bodyHash: string;
    kind: WebhookEventKind;
    repository: string;
    number: number | null;
    title: string;
    receivedAt: Date;
  },
): Promise<boolean> {
  const { userId, deliveryId, bodyHash, kind, repository, number, title, receivedAt } = input;
  // No conflict target: a repeated delivery ID and a replayed body (fresh ID) are both dropped.
  const rows = await tx<{ id: string }[]>`
    insert into webhook_events
      (id, user_id, source, delivery_id, body_hash, kind, repository, number, title, received_at)
    values (${uuidv7()}, ${userId}, 'github', ${deliveryId}, ${bodyHash}, ${kind}, ${repository},
      ${number}, ${title}, ${receivedAt})
    on conflict do nothing
    returning id`;
  return rows.length === 1;
}

/** Deletes the owner's events received before `before` (7-day retention, architecture 03). */
export async function deleteWebhookEventsBefore(tx: Tx, before: Date): Promise<number> {
  const rows = await tx`delete from webhook_events where received_at < ${before} returning id`;
  return rows.length;
}

export async function listWebhookEvents(tx: Tx, limit: number): Promise<WebhookEventRow[]> {
  return await tx<WebhookEventRow[]>`
    select id, kind, repository, number, title, received_at as "receivedAt"
    from webhook_events where source = 'github'
    order by received_at desc, id desc limit ${limit}`;
}

/** Events received at or after `since`, newest first (briefings, BRF-1). */
export async function webhookEventsSince(
  tx: Tx,
  input: { since: Date; limit: number },
): Promise<WebhookEventRow[]> {
  const { since, limit } = input;
  return await tx<WebhookEventRow[]>`
    select id, kind, repository, number, title, received_at as "receivedAt"
    from webhook_events where source = 'github' and received_at >= ${since}
    order by received_at desc, id desc limit ${limit}`;
}

export async function recordAudit(
  tx: Tx,
  input: { userId: string; action: string; target: string; details: Record<string, string> },
): Promise<void> {
  const { userId, action, target, details } = input;
  await tx`
    insert into audit_logs (id, user_id, actor, action, target, details)
    values (${uuidv7()}, ${userId}, 'owner', ${action}, ${target}, ${tx.json(details)})`;
}
