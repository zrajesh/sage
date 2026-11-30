/**
 * Notifications repository (ADR-047). Responsibility: the SQL for notifications, deliveries, rules,
 * preferences (the `notifications` key of `user_settings.settings`) and push subscriptions. Every
 * function runs inside the owner's transaction, under row-level security.
 */
import { uuidv7 } from "@/server/platform/db/ids";
import { toJsonValue } from "@/server/platform/db/json";
import type { Tx } from "@/server/platform/db/tx";

/** Serialises notify calls for one condition so two at once cannot both pass the cooldown. */
export async function lockCondition(tx: Tx, key: string): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}

export async function hasRecent(
  tx: Tx,
  input: { dedupeKey: string; cooldownMinutes: number },
): Promise<boolean> {
  const { dedupeKey, cooldownMinutes } = input;
  const rows = await tx<{ found: boolean }[]>`
    select exists (
      select 1 from notifications
      where dedupe_key = ${dedupeKey}
        and created_at > now() - make_interval(mins => ${cooldownMinutes})
    ) as found`;
  return rows[0]?.found ?? false;
}

export type NewNotification = {
  userId: string;
  type: string;
  priority: string;
  title: string;
  reason: string;
  link: string | null;
  dedupeKey: string;
  inApp: boolean;
};

export async function insertNotification(tx: Tx, notification: NewNotification): Promise<string> {
  const { userId, type, priority, title, reason, link, dedupeKey, inApp } = notification;
  const id = uuidv7();
  await tx`
    insert into notifications (id, user_id, type, priority, title, reason, link, dedupe_key, in_app)
    values (${id}, ${userId}, ${type}, ${priority}, ${title}, ${reason}, ${link}, ${dedupeKey},
            ${inApp})`;
  return id;
}

export async function insertDelivery(
  tx: Tx,
  delivery: { userId: string; notificationId: string; channel: string },
): Promise<string> {
  const { userId, notificationId, channel } = delivery;
  const id = uuidv7();
  await tx`
    insert into notification_deliveries (id, user_id, notification_id, channel)
    values (${id}, ${userId}, ${notificationId}, ${channel})`;
  return id;
}

export type NotificationRow = {
  id: string;
  type: string;
  priority: string;
  title: string;
  reason: string;
  link: string | null;
  status: string;
  created_at: Date;
};

export async function listInbox(
  tx: Tx,
  filter: { isUnreadOnly: boolean; type: string | null; priority: string | null; limit: number },
): Promise<NotificationRow[]> {
  const { isUnreadOnly, type, priority, limit } = filter;
  return await tx<NotificationRow[]>`
    select id, type, priority, title, reason, link, status, created_at from notifications
    where in_app and status <> 'dismissed'
      and (${!isUnreadOnly} or status = 'unread')
      and (${type}::text is null or type = ${type})
      and (${priority}::text is null or priority = ${priority})
    order by created_at desc, id desc
    limit ${limit}`;
}

export async function countUnread(tx: Tx): Promise<number> {
  const rows = await tx<{ count: number }[]>`
    select count(*)::int as count from notifications where in_app and status = 'unread'`;
  return rows[0]?.count ?? 0;
}

/** Marks one notification read or dismissed. Returns whether it exists. */
/**
 * Read keeps a dismissed item dismissed. Dismiss leaves `read_at` alone, so Restore (the undo of a
 * dismiss) can bring the item back as it was: unread when it was never read.
 */
export async function setStatus(
  tx: Tx,
  input: { id: string; action: "read" | "dismiss" | "restore" },
): Promise<boolean> {
  const { id, action } = input;
  const rows =
    action === "read"
      ? await tx`
          update notifications
          set status = case when status = 'dismissed' then status else 'read' end,
              read_at = coalesce(read_at, now()), updated_at = now()
          where id = ${id} returning id`
      : action === "dismiss"
        ? await tx`
            update notifications set status = 'dismissed', updated_at = now()
            where id = ${id} returning id`
        : await tx`
            update notifications
            set status = case
                  when status <> 'dismissed' then status
                  when read_at is null then 'unread'
                  else 'read'
                end,
                updated_at = now()
            where id = ${id} returning id`;
  return rows.length > 0;
}

export async function markAllRead(tx: Tx): Promise<number> {
  const rows = await tx`
    update notifications set status = 'read', read_at = now(), updated_at = now()
    where status = 'unread' returning id`;
  return rows.length;
}

export type RuleRow = {
  type: string;
  in_app: boolean;
  push: boolean;
  email: boolean;
  min_priority: string;
  cooldown_minutes: number;
  is_muted: boolean;
};

export async function listRules(tx: Tx): Promise<RuleRow[]> {
  return await tx<RuleRow[]>`
    select type, in_app, push, email, min_priority, cooldown_minutes, is_muted
    from notification_rules`;
}

export async function upsertRule(tx: Tx, rule: RuleRow & { userId: string }): Promise<void> {
  const { userId, type, in_app, push, email, min_priority, cooldown_minutes, is_muted } = rule;
  await tx`
    insert into notification_rules
      (id, user_id, type, in_app, push, email, min_priority, cooldown_minutes, is_muted)
    values (${uuidv7()}, ${userId}, ${type}, ${in_app}, ${push}, ${email}, ${min_priority},
            ${cooldown_minutes}, ${is_muted})
    on conflict (user_id, type) do update
    set in_app = excluded.in_app, push = excluded.push, email = excluded.email,
        min_priority = excluded.min_priority, cooldown_minutes = excluded.cooldown_minutes,
        is_muted = excluded.is_muted, updated_at = now()`;
}

export async function readPreferences(tx: Tx): Promise<unknown> {
  const rows = await tx<{ value: unknown }[]>`
    select settings -> 'notifications' as value from user_settings`;
  return rows[0]?.value ?? null;
}

export async function writePreferences(
  tx: Tx,
  input: { userId: string; value: unknown },
): Promise<void> {
  const { userId, value } = input;
  const patch = toJsonValue({ notifications: value });
  await tx`
    insert into user_settings (user_id, settings) values (${userId}, ${tx.json(patch)})
    on conflict (user_id) do update
    set settings = user_settings.settings || ${tx.json(patch)}, updated_at = now()`;
}

export type DeliveryRow = {
  status: string;
  channel: string;
  type: string;
  priority: string;
  link: string | null;
};

/** The delivery and its notification, the delivery locked until the transaction ends. */
export async function lockDelivery(tx: Tx, id: string): Promise<DeliveryRow | undefined> {
  const rows = await tx<DeliveryRow[]>`
    select d.status, d.channel, n.type, n.priority, n.link
    from notification_deliveries d join notifications n on n.id = d.notification_id
    where d.id = ${id}
    for update of d`;
  return rows[0];
}

export async function finishDelivery(
  tx: Tx,
  input: { id: string; status: "sent" | "skipped"; outcomeCode: string | null },
): Promise<void> {
  const { id, status, outcomeCode } = input;
  await tx`
    update notification_deliveries
    set status = ${status}, outcome_code = ${outcomeCode},
        sent_at = case when ${status} = 'sent' then now() else null end, updated_at = now()
    where id = ${id}`;
}

/** Push and email sent since `since`, urgent ones left out (they do not count to the daily limit). */
export async function countSentSince(tx: Tx, since: Date): Promise<number> {
  const rows = await tx<{ count: number }[]>`
    select count(*)::int as count
    from notification_deliveries d join notifications n on n.id = d.notification_id
    where d.status = 'sent' and d.sent_at >= ${since} and n.priority <> 'urgent'`;
  return rows[0]?.count ?? 0;
}

export type SubscriptionRow = { id: string; endpoint: string; p256dh: string; auth: string };

export async function listSubscriptions(tx: Tx): Promise<SubscriptionRow[]> {
  return await tx<SubscriptionRow[]>`
    select id, endpoint, p256dh, auth from push_subscriptions order by created_at`;
}

export async function countSubscriptions(tx: Tx): Promise<number> {
  const rows = await tx<{ count: number }[]>`
    select count(*)::int as count from push_subscriptions`;
  return rows[0]?.count ?? 0;
}

export async function upsertSubscription(
  tx: Tx,
  input: { userId: string; endpoint: string; p256dh: string; auth: string },
): Promise<void> {
  const { userId, endpoint, p256dh, auth } = input;
  await tx`
    insert into push_subscriptions (id, user_id, endpoint, p256dh, auth)
    values (${uuidv7()}, ${userId}, ${endpoint}, ${p256dh}, ${auth})
    on conflict (user_id, endpoint) do update
    set p256dh = excluded.p256dh, auth = excluded.auth, updated_at = now()`;
}

export async function deleteSubscription(tx: Tx, endpoint: string): Promise<boolean> {
  const rows = await tx`delete from push_subscriptions where endpoint = ${endpoint} returning id`;
  return rows.length > 0;
}

export async function deleteSubscriptionById(tx: Tx, id: string): Promise<void> {
  await tx`delete from push_subscriptions where id = ${id}`;
}
