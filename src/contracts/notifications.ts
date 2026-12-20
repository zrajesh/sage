/**
 * Notification contracts shared by the API and the interface (NTF-1 to NTF-5; design 04 section 20;
 * ADR-047). Each type names who produces it and the short public title that push and email carry
 * instead of the in-app title, which can hold private content (NTF-5).
 */
import * as z from "zod/mini";
import { wallTimeSchema } from "./wall-time";

export const NOTIFICATION_PRIORITY_VALUES = ["low", "normal", "high", "urgent"] as const;
export type NotificationPriority = (typeof NOTIFICATION_PRIORITY_VALUES)[number];

export const NOTIFICATION_CHANNEL_VALUES = ["push", "email"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNEL_VALUES)[number];

export const NOTIFICATION_TYPE_VALUES = [
  "automation_paused",
  "research_done",
  "briefing_ready",
  "shopping_done",
  "price_drop",
  "backup_failed",
  "test",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPE_VALUES)[number];

export const NOTIFICATION_STATUS_VALUES = ["unread", "read", "dismissed"] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUS_VALUES)[number];

export const notificationPrioritySchema = z.enum(NOTIFICATION_PRIORITY_VALUES);
export const notificationTypeSchema = z.enum(NOTIFICATION_TYPE_VALUES);

/** Ordering for thresholds: a notification passes when its rank is at least the rule's. */
export function priorityRank(priority: NotificationPriority): number {
  return NOTIFICATION_PRIORITY_VALUES.indexOf(priority);
}

export type NotificationRule = {
  type: NotificationType;
  inApp: boolean;
  push: boolean;
  email: boolean;
  /** Push and email go out only at or above this priority; the inbox shows every priority. */
  minPriority: NotificationPriority;
  /** The same condition (dedupe key) notifies again only after this many minutes. */
  cooldownMinutes: number;
  /** "Mute this type": nothing new of this type is recorded until unmuted. */
  isMuted: boolean;
};

type TypeInfo = {
  label: string;
  description: string;
  /** Sent by push and email instead of the in-app title (NTF-5). */
  publicTitle: string;
  defaults: Omit<NotificationRule, "type">;
};

export const NOTIFICATION_TYPES: Record<NotificationType, TypeInfo> = {
  automation_paused: {
    label: "Automation paused",
    description: "An automation failed three times in a row and was paused.",
    publicTitle: "Sage paused an automation",
    defaults: {
      inApp: true,
      push: true,
      email: true,
      minPriority: "normal",
      cooldownMinutes: 1440,
      isMuted: false,
    },
  },
  research_done: {
    label: "Research finished",
    description: "A research report you started is ready in Knowledge.",
    publicTitle: "Your Sage research is ready",
    defaults: {
      inApp: true,
      push: true,
      email: false,
      minPriority: "normal",
      cooldownMinutes: 1,
      isMuted: false,
    },
  },
  briefing_ready: {
    label: "Briefing ready",
    description: "An automation prepared your daily briefing or weekly review.",
    publicTitle: "Your Sage briefing is ready",
    defaults: {
      inApp: true,
      push: true,
      email: false,
      minPriority: "normal",
      cooldownMinutes: 60,
      isMuted: false,
    },
  },
  shopping_done: {
    label: "Shopping research",
    description: "A shopping comparison you started is ready, or needs one answer from you.",
    publicTitle: "Your Sage shopping research has news",
    defaults: {
      inApp: true,
      push: true,
      email: false,
      minPriority: "normal",
      cooldownMinutes: 1,
      isMuted: false,
    },
  },
  price_drop: {
    label: "Price drops",
    description: "A product you watch costs less than when Sage last checked.",
    publicTitle: "A price you watch dropped",
    defaults: {
      inApp: true,
      push: true,
      email: false,
      minPriority: "normal",
      cooldownMinutes: 1,
      isMuted: false,
    },
  },
  backup_failed: {
    label: "Backup failed",
    description: "Sage could not take today's encrypted backup of your data.",
    publicTitle: "A Sage backup failed",
    defaults: {
      inApp: true,
      push: true,
      email: true,
      minPriority: "normal",
      cooldownMinutes: 1440,
      isMuted: false,
    },
  },
  test: {
    label: "Test notification",
    description: "Sent when you choose Send test notification.",
    publicTitle: "Sage test notification",
    defaults: {
      inApp: true,
      push: true,
      email: true,
      minPriority: "low",
      cooldownMinutes: 1,
      isMuted: false,
    },
  },
};

const MAX_COOLDOWN_MINUTES = 7 * 24 * 60;

export const notificationRuleSchema = z.object({
  type: notificationTypeSchema,
  inApp: z.boolean(),
  push: z.boolean(),
  email: z.boolean(),
  minPriority: notificationPrioritySchema,
  cooldownMinutes: z.int().check(z.gte(0), z.lte(MAX_COOLDOWN_MINUTES)),
  isMuted: z.boolean(),
});

/** PATCH body for one type's rule: any subset of the fields. */
export const updateNotificationRuleBodySchema = z.strictObject(
  z.partial(z.omit(notificationRuleSchema, { type: true })).shape,
);
export type UpdateNotificationRuleBody = z.infer<typeof updateNotificationRuleBodySchema>;

export const quietHoursSchema = z.object({
  isEnabled: z.boolean(),
  /** Local wall time in the owner's time zone; an end before the start wraps past midnight. */
  start: wallTimeSchema,
  end: wallTimeSchema,
});

export const MAX_DAILY_LIMIT = 50;

export const notificationPreferencesSchema = z.object({
  quietHours: quietHoursSchema,
  /** Push and email sent per local day, urgent ones excepted. */
  dailyLimit: z.int().check(z.gte(0), z.lte(MAX_DAILY_LIMIT)),
  /** Where email notifications go; email stays off until it is set. */
  emailAddress: z.nullable(z.email().check(z.maxLength(254))),
});
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  quietHours: { isEnabled: false, start: "22:00", end: "07:00" },
  dailyLimit: 10,
  emailAddress: null,
};

export const updateNotificationPreferencesBodySchema = z.strictObject(
  z.partial(notificationPreferencesSchema).shape,
);
export type UpdateNotificationPreferencesBody = z.infer<
  typeof updateNotificationPreferencesBodySchema
>;

export const notificationItemSchema = z.object({
  id: z.string(),
  type: notificationTypeSchema,
  priority: notificationPrioritySchema,
  title: z.string(),
  /** The why-sent line (NTF-4). */
  reason: z.string(),
  /** In-app path of the item it is about, or null. */
  link: z.nullable(z.string()),
  status: z.enum(NOTIFICATION_STATUS_VALUES),
  createdAt: z.string(),
});
export type NotificationItem = z.infer<typeof notificationItemSchema>;

export const notificationListSchema = z.object({
  items: z.array(notificationItemSchema),
  unreadCount: z.int(),
});
export type NotificationList = z.infer<typeof notificationListSchema>;

export const notificationListQuerySchema = z.object({
  filter: z._default(z.enum(["all", "unread"]), "all"),
  type: z.optional(notificationTypeSchema),
  priority: z.optional(notificationPrioritySchema),
});

/** Open marks read, Dismiss hides, Restore undoes a dismiss. */
export const notificationActionSchema = z.enum(["read", "dismiss", "restore"]);
export type NotificationAction = z.infer<typeof notificationActionSchema>;
export const notificationActionBodySchema = z.object({ action: notificationActionSchema });

/** A browser push subscription as the Push API gives it (only https endpoints are accepted). */
export const pushSubscriptionBodySchema = z.object({
  endpoint: z.url().check(
    z.maxLength(2048),
    z.refine((value) => value.startsWith("https://"), "Push endpoints use https"),
  ),
  keys: z.object({
    p256dh: z.string().check(z.minLength(1), z.maxLength(200)),
    auth: z.string().check(z.minLength(1), z.maxLength(100)),
  }),
});
export type PushSubscriptionBody = z.infer<typeof pushSubscriptionBodySchema>;

export const notificationSettingsSchema = z.object({
  rules: z.array(notificationRuleSchema),
  preferences: notificationPreferencesSchema,
  /** Devices that can receive push. */
  pushDevices: z.int(),
  /** The key a browser subscribes to push with (application server key, base64url). */
  pushPublicKey: z.string(),
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;
