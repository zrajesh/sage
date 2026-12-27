/**
 * Notification endpoints (NTF-1 to NTF-4; architecture 02; ADR-047). Writes need the same origin and
 * share a per-owner limit. A new notification's deliveries run in the background: the dispatcher is
 * started after the transaction that queued them commits.
 * Public: one `...Response` function per route.
 */
import * as z from "zod/mini";
import {
  notificationActionBodySchema,
  notificationListQuerySchema,
  notificationTypeSchema,
  pushSubscriptionBodySchema,
  updateNotificationPreferencesBodySchema,
  updateNotificationRuleBodySchema,
} from "@/contracts/notifications";
import { getConfig } from "@/server/platform/config/config";
import { createProviders } from "@/server/platform/providers";
import { getDb } from "@/server/platform/db/client";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { assertSameOrigin } from "@/server/platform/http/origin";
import { enforceRateLimit } from "@/server/platform/http/rate-limit";
import { kickDispatcher } from "@/workflows/dispatcher";
import {
  actOnNotification,
  addPushDevice,
  getNotificationSettings,
  listNotifications,
  markAllNotificationsRead,
  removePushDevice,
  sendTestNotification,
  updateNotificationPreferences,
  updateNotificationRule,
  validNotificationId,
} from "./service";
import { readJsonBody } from "@/server/platform/http/limited-form";
import { attentionCounts } from "./attention";

type Owner = { request: Request; userId: string };

async function jsonBody(request: Request): Promise<unknown> {
  return await readJsonBody(request);
}

async function guardWrite(request: Request, userId: string): Promise<void> {
  assertSameOrigin(request, getConfig().appUrl);
  await enforceRateLimit(getDb(), {
    bucket: `notifications:write:${userId}`,
    limit: 120,
    windowSeconds: 600,
  });
}

export async function listNotificationsResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  const { searchParams } = new URL(request.url);
  const { filter, type, priority } = notificationListQuerySchema.parse(
    Object.fromEntries(searchParams),
  );
  const list = await withOwner(getDb(), userId, (tx) =>
    listNotifications(tx, { isUnreadOnly: filter === "unread", type, priority }),
  );
  return Response.json(list);
}

/** The shell's badge counts (ADR-182): read-only, so no origin check or write limit. */
export async function attentionCountsResponse(userId: string): Promise<Response> {
  const counts = await withOwner(getDb(), userId, (tx) => attentionCounts(tx, new Date()));
  return Response.json(counts);
}

/** Open marks read; Dismiss hides it from the inbox; Restore undoes a dismiss. */
export async function actOnNotificationResponse(input: Owner & { id: string }): Promise<Response> {
  const { request, userId, id } = input;
  await guardWrite(request, userId);
  const { action } = notificationActionBodySchema.parse(await jsonBody(request));
  await withOwner(getDb(), userId, (tx) =>
    actOnNotification(tx, { id: validNotificationId(id), action }),
  );
  return Response.json({ action });
}

export async function markAllReadResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  await guardWrite(request, userId);
  const updated = await withOwner(getDb(), userId, (tx) => markAllNotificationsRead(tx));
  return Response.json({ updated });
}

export async function getNotificationSettingsResponse(input: {
  userId: string;
}): Promise<Response> {
  const { userId } = input;
  const settings = await withOwner(getDb(), userId, (tx) => getNotificationSettings(tx));
  const { publicKey } = createProviders(getConfig()).push;
  return Response.json({ ...settings, pushPublicKey: publicKey });
}

export async function updatePreferencesResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  await guardWrite(request, userId);
  const body = updateNotificationPreferencesBodySchema.parse(await jsonBody(request));
  const preferences = await withOwner(getDb(), userId, (tx) =>
    updateNotificationPreferences(tx, { userId, body }),
  );
  return Response.json(preferences);
}

/** Changes one type's rule; "Mute this type" is `{ "isMuted": true }`. */
export async function updateRuleResponse(input: Owner & { type: string }): Promise<Response> {
  const { request, userId, type: rawType } = input;
  await guardWrite(request, userId);
  const { success, data: type } = notificationTypeSchema.safeParse(rawType);
  if (!success) {
    throw errors.notFound();
  }
  const body = updateNotificationRuleBodySchema.parse(await jsonBody(request));
  const rule = await withOwner(getDb(), userId, (tx) =>
    updateNotificationRule(tx, { userId, type, body }),
  );
  return Response.json(rule);
}

/** "Send test notification": answers `created`, or `cooldown` when one was sent in the last minute. */
export async function sendTestResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  await guardWrite(request, userId);
  const result = await withOwner(getDb(), userId, (tx) => sendTestNotification(tx, { userId }));
  kickDispatcher();
  return Response.json(
    { status: result.status },
    { status: result.status === "created" ? 201 : 200 },
  );
}

export async function addPushDeviceResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  await guardWrite(request, userId);
  const body = pushSubscriptionBodySchema.parse(await jsonBody(request));
  await withOwner(getDb(), userId, (tx) => addPushDevice(tx, { userId, body }));
  return Response.json({ status: "subscribed" }, { status: 201 });
}

export async function removePushDeviceResponse(input: Owner): Promise<Response> {
  const { request, userId } = input;
  await guardWrite(request, userId);
  const { endpoint } = z
    .pick(pushSubscriptionBodySchema, { endpoint: true })
    .parse(await jsonBody(request));
  await withOwner(getDb(), userId, (tx) => removePushDevice(tx, endpoint));
  return Response.json({ status: "removed" });
}
