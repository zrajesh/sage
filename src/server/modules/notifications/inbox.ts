/**
 * Notification inbox (NTF-1, NTF-4; design 03 and 04 section 20; ADR-047). Responsibility: list what
 * the owner sees in the inbox (dismissed ones and types with the inbox turned off are left out),
 * mark one read or dismissed, and mark all read.
 * Public: listNotifications, actOnNotification, markAllNotificationsRead, validNotificationId.
 */
import { z } from "zod";
import {
  NOTIFICATION_PRIORITY_VALUES,
  NOTIFICATION_STATUS_VALUES,
  NOTIFICATION_TYPE_VALUES,
  type NotificationItem,
  type NotificationList,
  type NotificationPriority,
  type NotificationType,
} from "@/contracts/notifications";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import * as repository from "./repository";

const INBOX_LIMIT = 100;

/** A malformed id can never name a notification, so it is a 404 like a foreign one. */
export function validNotificationId(id: string): string {
  if (!z.uuid().safeParse(id).success) {
    throw errors.notFound();
  }
  return id;
}

function itemOf(row: repository.NotificationRow): NotificationItem | null {
  const { id, type, priority, title, reason, link, status, created_at } = row;
  const knownType = NOTIFICATION_TYPE_VALUES.find((value) => value === type);
  if (knownType === undefined) {
    return null;
  }
  return {
    id,
    type: knownType,
    priority: NOTIFICATION_PRIORITY_VALUES.find((value) => value === priority) ?? "normal",
    title,
    reason,
    link,
    status: NOTIFICATION_STATUS_VALUES.find((value) => value === status) ?? "unread",
    createdAt: created_at.toISOString(),
  };
}

export async function listNotifications(
  tx: Tx,
  filter: {
    isUnreadOnly: boolean;
    type?: NotificationType | undefined;
    priority?: NotificationPriority | undefined;
  },
): Promise<NotificationList> {
  const { isUnreadOnly, type = null, priority = null } = filter;
  const rows = await repository.listInbox(tx, { isUnreadOnly, type, priority, limit: INBOX_LIMIT });
  return {
    items: rows.map(itemOf).filter((item) => item !== null),
    unreadCount: await repository.countUnread(tx),
  };
}

export async function actOnNotification(
  tx: Tx,
  input: { id: string; action: "read" | "dismiss" },
): Promise<void> {
  const { id, action } = input;
  const status = action === "read" ? "read" : "dismissed";
  if (!(await repository.setStatus(tx, { id, status }))) {
    throw errors.notFound();
  }
}

export async function markAllNotificationsRead(tx: Tx): Promise<number> {
  return await repository.markAllRead(tx);
}
