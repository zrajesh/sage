/**
 * Notification rules, preferences and push devices (NTF-2, NTF-3; design 04 sections 20 and 21;
 * ADR-047). A type without a stored rule uses its defaults from type-delivery. Preferences live under
 * the `notifications` key of the owner's settings; stored values that no longer parse fall back to
 * the defaults field by field rather than failing the owner's notifications.
 * Public: ruleFor, channelAllowed, notificationPreferences, getNotificationSettings,
 * updateNotificationRule, updateNotificationPreferences, addPushDevice, removePushDevice.
 */
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_PRIORITY_VALUES,
  NOTIFICATION_TYPE_VALUES,
  notificationPreferencesSchema,
  priorityRank,
  type NotificationChannel,
  type NotificationPreferences,
  type NotificationPriority,
  type NotificationRule,
  type NotificationSettings,
  type NotificationType,
  type PushSubscriptionBody,
  type UpdateNotificationPreferencesBody,
  type UpdateNotificationRuleBody,
} from "@/contracts/notifications";
import * as z from "zod/mini";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import * as repository from "./repository";
import { NOTIFICATION_TYPE_DELIVERY } from "./type-delivery";

const priorityOf = (value: string): NotificationPriority =>
  NOTIFICATION_PRIORITY_VALUES.find((priority) => priority === value) ?? "normal";

function ruleOf(type: NotificationType, row: repository.RuleRow | undefined): NotificationRule {
  if (row === undefined) {
    return { type, ...NOTIFICATION_TYPE_DELIVERY[type].defaults };
  }
  const { in_app, push, email, min_priority, cooldown_minutes, is_muted } = row;
  return {
    type,
    inApp: in_app,
    push,
    email,
    minPriority: priorityOf(min_priority),
    cooldownMinutes: cooldown_minutes,
    isMuted: is_muted,
  };
}

async function allRules(tx: Tx): Promise<NotificationRule[]> {
  const rows = await repository.listRules(tx);
  return NOTIFICATION_TYPE_VALUES.map((type) =>
    ruleOf(
      type,
      rows.find((row) => row.type === type),
    ),
  );
}

export async function ruleFor(tx: Tx, type: NotificationType): Promise<NotificationRule> {
  const rows = await repository.listRules(tx);
  return ruleOf(
    type,
    rows.find((row) => row.type === type),
  );
}

/** Push or email goes out when the type has the channel on and the priority meets its threshold. */
export function channelAllowed(
  rule: NotificationRule,
  input: { channel: NotificationChannel; priority: NotificationPriority },
): boolean {
  const { channel, priority } = input;
  return rule[channel] && priorityRank(priority) >= priorityRank(rule.minPriority);
}

function parsedOr<T>(schema: z.ZodMiniType<T>, value: unknown, fallback: T): T {
  const { success, data } = schema.safeParse(value);
  return success ? data : fallback;
}

export async function notificationPreferences(tx: Tx): Promise<NotificationPreferences> {
  const stored = parsedOr(
    z.record(z.string(), z.unknown()),
    await repository.readPreferences(tx),
    {},
  );
  const { quietHours, dailyLimit, emailAddress } = stored;
  const { shape } = notificationPreferencesSchema;
  const { quietHours: quietSchema, dailyLimit: limitSchema, emailAddress: addressSchema } = shape;
  const defaults = DEFAULT_NOTIFICATION_PREFERENCES;
  const {
    quietHours: defaultQuiet,
    dailyLimit: defaultLimit,
    emailAddress: defaultAddress,
  } = defaults;
  return {
    quietHours: parsedOr(quietSchema, quietHours, defaultQuiet),
    dailyLimit: parsedOr(limitSchema, dailyLimit, defaultLimit),
    emailAddress: parsedOr(addressSchema, emailAddress, defaultAddress),
  };
}

export async function getNotificationSettings(
  tx: Tx,
): Promise<Omit<NotificationSettings, "pushPublicKey">> {
  return {
    rules: await allRules(tx),
    preferences: await notificationPreferences(tx),
    pushDevices: await repository.countSubscriptions(tx),
  };
}

export async function updateNotificationRule(
  tx: Tx,
  input: { userId: string; type: NotificationType; body: UpdateNotificationRuleBody },
): Promise<NotificationRule> {
  const { userId, type, body } = input;
  const current = await ruleFor(tx, type);
  const next: NotificationRule = { ...current };
  for (const [key, value] of Object.entries(body)) {
    if (value !== undefined) {
      Object.assign(next, { [key]: value });
    }
  }
  const { inApp, push, email, minPriority, cooldownMinutes, isMuted } = next;
  await repository.upsertRule(tx, {
    userId,
    type,
    in_app: inApp,
    push,
    email,
    min_priority: minPriority,
    cooldown_minutes: cooldownMinutes,
    is_muted: isMuted,
  });
  return next;
}

export async function updateNotificationPreferences(
  tx: Tx,
  input: { userId: string; body: UpdateNotificationPreferencesBody },
): Promise<NotificationPreferences> {
  const { userId, body } = input;
  const current = await notificationPreferences(tx);
  const next = { ...current };
  for (const [key, value] of Object.entries(body)) {
    if (value !== undefined) {
      Object.assign(next, { [key]: value });
    }
  }
  await repository.writePreferences(tx, { userId, value: next });
  return next;
}

export async function addPushDevice(
  tx: Tx,
  input: { userId: string; body: PushSubscriptionBody },
): Promise<void> {
  const { userId, body } = input;
  const { endpoint, keys } = body;
  const { p256dh, auth } = keys;
  await repository.upsertSubscription(tx, { userId, endpoint, p256dh, auth });
}

export async function removePushDevice(tx: Tx, endpoint: string): Promise<void> {
  if (!(await repository.deleteSubscription(tx, endpoint))) {
    throw errors.notFound();
  }
}
