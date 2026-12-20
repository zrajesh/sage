/**
 * Notifications (NTF-1 to NTF-5; architecture 03; ADR-047). Responsibility: record a notification
 * when its type's rule and cooldown allow it, and queue its push and email deliveries, held until
 * quiet hours end unless urgent; send a delivery once its time comes, within the daily limit, with
 * the type's short public title only. Modules call `notify` inside their own transaction, so a
 * notification exists exactly when the change it reports does.
 * Public: notify, deliverNotification, sendTestNotification, plus the inbox, rules, preferences and
 * push device functions in ./inbox and ./settings.
 */
import {
  NOTIFICATION_PRIORITY_VALUES,
  NOTIFICATION_TYPES,
  type NotificationChannel,
  type NotificationPriority,
  type NotificationType,
} from "@/contracts/notifications";
import { ownerTimeZone } from "@/server/modules/access/service";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import type { Tx } from "@/server/platform/db/tx";
import type { EmailProvider } from "@/server/platform/email/types";
import type { PushProvider } from "@/server/platform/push/types";
import { isTimeZone } from "@/server/platform/time/schedule";
import { localDayStart, quietUntil } from "./quiet-hours";
import * as repository from "./repository";
import { NOTIFICATION_TYPE_DELIVERY } from "./type-delivery";
import { channelAllowed, notificationPreferences, ruleFor } from "./settings";

export {
  actOnNotification,
  listNotifications,
  markAllNotificationsRead,
  validNotificationId,
} from "./inbox";
export {
  addPushDevice,
  getNotificationSettings,
  removePushDevice,
  updateNotificationPreferences,
  updateNotificationRule,
} from "./settings";

const CHANNELS: readonly NotificationChannel[] = ["push", "email"];
const DELIVERY_ATTEMPTS = 3;

export type NotifyInput = {
  userId: string;
  type: NotificationType;
  priority: NotificationPriority;
  /** In-app only; may name the owner's items. Push and email use the type's public title. */
  title: string;
  /** Why it was sent (NTF-4). */
  reason: string;
  link: string | null;
  /** The condition: the same key within the type's cooldown is not recorded again. */
  dedupeKey: string;
  now?: Date;
};

export type NotifyResult =
  | { status: "created"; id: string; channels: NotificationChannel[] }
  | { status: "muted" }
  | { status: "cooldown" };

async function zoneOf(tx: Tx): Promise<string> {
  const timeZone = await ownerTimeZone(tx);
  return isTimeZone(timeZone) ? timeZone : "UTC";
}

async function holdSeconds(
  tx: Tx,
  input: { priority: NotificationPriority; now: Date },
): Promise<number> {
  const { priority, now } = input;
  if (priority === "urgent") {
    return 0;
  }
  const { quietHours } = await notificationPreferences(tx);
  const until = quietUntil(quietHours, { timeZone: await zoneOf(tx), now });
  return until === null ? 0 : Math.ceil((until.getTime() - now.getTime()) / 1000);
}

export async function notify(tx: Tx, input: NotifyInput): Promise<NotifyResult> {
  const { userId, type, priority, title, reason, link, dedupeKey, now = new Date() } = input;
  const rule = await ruleFor(tx, type);
  if (rule.isMuted) {
    return { status: "muted" };
  }
  const { cooldownMinutes, inApp } = rule;
  await repository.lockCondition(tx, `${userId}:${dedupeKey}`);
  if (await repository.hasRecent(tx, { dedupeKey, cooldownMinutes })) {
    return { status: "cooldown" };
  }
  const id = await repository.insertNotification(tx, {
    userId,
    type,
    priority,
    title,
    reason,
    link,
    dedupeKey,
    inApp,
  });
  const channels = CHANNELS.filter((channel) => channelAllowed(rule, { channel, priority }));
  const delaySeconds = channels.length > 0 ? await holdSeconds(tx, { priority, now }) : 0;
  for (const channel of channels) {
    const deliveryId = await repository.insertDelivery(tx, { userId, notificationId: id, channel });
    await enqueueWorkflow(tx, {
      userId,
      kind: "notification_delivery",
      subjectId: deliveryId,
      input: { deliveryId },
      maxAttempts: DELIVERY_ATTEMPTS,
      delaySeconds,
    });
  }
  return { status: "created", id, channels };
}

/** "Send test notification" (design 04 section 21): a normal notification through every channel. */
export async function sendTestNotification(
  tx: Tx,
  input: { userId: string; now?: Date },
): Promise<NotifyResult> {
  return await notify(tx, {
    ...input,
    type: "test",
    priority: "normal",
    title: "Test notification",
    reason: "You asked for a test notification.",
    link: "/notifications",
    dedupeKey: "test",
  });
}

export type DeliveryProviders = { email: EmailProvider; push: PushProvider; appUrl: string };

type Sendable = { channel: string; title: string; path: string };

async function sendEmail(
  tx: Tx,
  input: Sendable & { providers: DeliveryProviders },
): Promise<string | null> {
  const { title, path, providers } = input;
  const { emailAddress } = await notificationPreferences(tx);
  if (emailAddress === null) {
    return "no_address";
  }
  const { email, appUrl } = providers;
  await email.send({
    to: emailAddress,
    subject: title,
    text: `${title}\n\nOpen Sage: ${appUrl}${path}`,
  });
  return null;
}

async function sendPush(
  tx: Tx,
  input: Sendable & { providers: DeliveryProviders },
): Promise<string | null> {
  const { title, path, providers } = input;
  let sent = 0;
  for (const { id, endpoint, p256dh, auth } of await repository.listSubscriptions(tx)) {
    const result = await providers.push.send({ endpoint, p256dh, auth }, { title, url: path });
    if (result === "gone") {
      await repository.deleteSubscriptionById(tx, id);
    } else {
      sent += 1;
    }
  }
  return sent > 0 ? null : "no_device";
}

/** Why a delivery should not go out now, or null when it may. */
async function blockedBy(
  tx: Tx,
  input: {
    channel: NotificationChannel;
    type: NotificationType;
    priority: NotificationPriority;
    now: Date;
  },
): Promise<string | null> {
  const { channel, type, priority, now } = input;
  const rule = await ruleFor(tx, type);
  if (rule.isMuted || !channelAllowed(rule, { channel, priority })) {
    return "rule_off";
  }
  if (priority === "urgent") {
    return null;
  }
  const { quietHours, dailyLimit } = await notificationPreferences(tx);
  const timeZone = await zoneOf(tx);
  if (quietUntil(quietHours, { timeZone, now }) !== null) {
    return "quiet_hours";
  }
  const sentToday = await repository.countSentSince(tx, localDayStart({ timeZone, now }));
  return sentToday >= dailyLimit ? "daily_limit" : null;
}

const channelOf = (value: string): NotificationChannel => (value === "email" ? "email" : "push");

const typeOf = (value: string): NotificationType | undefined =>
  Object.keys(NOTIFICATION_TYPES).find((type): type is NotificationType => type === value);

const priorityOf = (value: string): NotificationPriority =>
  NOTIFICATION_PRIORITY_VALUES.find((priority) => priority === value) ?? "normal";

/**
 * Sends one delivery if it is still pending and allowed; otherwise records why it was skipped.
 * At least once: a crash after sending and before commit sends again on retry.
 */
export async function deliverNotification(
  tx: Tx,
  input: { deliveryId: string; providers: DeliveryProviders; now?: Date },
): Promise<void> {
  const { deliveryId: id, providers, now = new Date() } = input;
  const row = await repository.lockDelivery(tx, id);
  if (row === undefined) {
    return;
  }
  const { status, link, type: typeCode, channel: channelCode, priority: priorityCode } = row;
  const type = typeOf(typeCode);
  if (status !== "pending" || type === undefined) {
    return;
  }
  const channel = channelOf(channelCode);
  const priority = priorityOf(priorityCode);
  const blocked = await blockedBy(tx, { channel, type, priority, now });
  if (blocked !== null) {
    await repository.finishDelivery(tx, { id, status: "skipped", outcomeCode: blocked });
    return;
  }
  const sendable = {
    channel,
    title: NOTIFICATION_TYPE_DELIVERY[type].publicTitle,
    path: link ?? "/notifications",
    providers,
  };
  const skipped =
    channel === "email" ? await sendEmail(tx, sendable) : await sendPush(tx, sendable);
  await repository.finishDelivery(tx, {
    id,
    status: skipped === null ? "sent" : "skipped",
    outcomeCode: skipped,
  });
}
