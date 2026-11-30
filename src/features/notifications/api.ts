/**
 * Notification API calls from the browser, with validated responses (design 04 section 20).
 * Public: fetchNotifications, actOn, markAllRead, fetchSettings, saveRule, savePreferences,
 * sendTest, savePushDevice, removePushDevice, type InboxFilter.
 */
import {
  notificationListSchema,
  notificationPreferencesSchema,
  notificationSettingsSchema,
  type NotificationAction,
  type NotificationList,
  type NotificationPreferences,
  type NotificationPriority,
  type NotificationSettings,
  type NotificationType,
  type PushSubscriptionBody,
  type UpdateNotificationPreferencesBody,
  type UpdateNotificationRuleBody,
} from "@/contracts/notifications";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

const BASE = "/api/v1/notifications";

export type InboxFilter = {
  isUnreadOnly: boolean;
  type?: NotificationType | undefined;
  priority?: NotificationPriority | undefined;
};

export async function fetchNotifications(
  filter: InboxFilter,
): Promise<LoadResult<NotificationList>> {
  const { isUnreadOnly, type, priority } = filter;
  const params = new URLSearchParams({ filter: isUnreadOnly ? "unread" : "all" });
  if (type !== undefined) params.set("type", type);
  if (priority !== undefined) params.set("priority", priority);
  return await loadJson(`${BASE}?${params.toString()}`, notificationListSchema);
}

async function write(url: string, init: { method: "POST" | "PATCH"; body?: unknown }) {
  const { method, body } = init;
  return await apiFetch(url, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch(() => undefined);
}

/** Open marks read; Dismiss hides it; Restore undoes a dismiss. False when it failed. */
export async function actOn(id: string, action: NotificationAction): Promise<boolean> {
  const response = await write(`${BASE}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: { action },
  });
  return response?.ok === true;
}

export async function markAllRead(): Promise<boolean> {
  return (await write(`${BASE}/read-all`, { method: "POST" }))?.ok === true;
}

export async function fetchSettings(): Promise<LoadResult<NotificationSettings>> {
  return await loadJson(`${BASE}/settings`, notificationSettingsSchema);
}

export async function saveRule(
  type: NotificationType,
  body: UpdateNotificationRuleBody,
): Promise<boolean> {
  const response = await write(`${BASE}/rules/${type}`, { method: "PATCH", body });
  return response?.ok === true;
}

export async function savePreferences(
  body: UpdateNotificationPreferencesBody,
): Promise<NotificationPreferences | null> {
  const response = await write(`${BASE}/settings`, { method: "PATCH", body });
  if (response?.ok !== true) return null;
  const { success, data } = notificationPreferencesSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? data : null;
}

/** "sent", "cooldown" (one went out in the last minute) or "failed". */
export async function sendTest(): Promise<"sent" | "cooldown" | "failed"> {
  const response = await write(`${BASE}/test`, { method: "POST" });
  if (response === undefined) return "failed";
  const { ok, status } = response;
  if (!ok) return "failed";
  return status === 201 ? "sent" : "cooldown";
}

/** Registers this browser's push subscription for the owner. False when it failed. */
export async function savePushDevice(subscription: PushSubscriptionBody): Promise<boolean> {
  const response = await write(`${BASE}/push-subscriptions`, {
    method: "POST",
    body: subscription,
  });
  return response?.ok === true;
}

export async function removePushDevice(endpoint: string): Promise<boolean> {
  const response = await apiFetch(`${BASE}/push-subscriptions`, {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ endpoint }),
  }).catch(() => undefined);
  return response?.ok === true;
}
