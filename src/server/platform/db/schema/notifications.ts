/**
 * Notifications (NTF-1 to NTF-5; architecture 03; ADR-047). A notification is one record per condition
 * that passed its rule and cooldown; deliveries are its push and email sends, one per channel, each
 * a workflow record so quiet hours can hold it. Rules hold one row per type the owner changed;
 * missing rows use the defaults in the contracts. Push subscriptions are the owner's devices.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./access";
import { createdAt, oneOf, ownerId, primaryKey, updatedAt } from "./common";

const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
const STATUSES = ["unread", "read", "dismissed"] as const;
const CHANNELS = ["push", "email"] as const;
const DELIVERY_STATUSES = ["pending", "sent", "skipped"] as const;
const CODE = "~ '^[a-z_]{1,60}$'";

export const notifications = pgTable(
  "notifications",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    priority: text("priority").notNull(),
    title: text("title").notNull(),
    reason: text("reason").notNull(),
    link: text("link"),
    /** Same key, same condition: a second one within the type's cooldown is not recorded. */
    dedupeKey: text("dedupe_key").notNull(),
    /** False when the owner turned the inbox off for this type; the record still drives delivery. */
    inApp: boolean("in_app").notNull().default(true),
    status: text("status").notNull().default("unread"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, dedupeKey, createdAt: created, status }) => [
    index("notifications_owner_dedupe").on(userId, dedupeKey, created),
    index("notifications_owner_status").on(userId, status, created),
    check("notifications_type_check", sql.raw(`type ${CODE}`)),
    check("notifications_priority_check", oneOf("priority", PRIORITIES)),
    check("notifications_status_check", oneOf("status", STATUSES)),
    check("notifications_title_check", sql`char_length(title) between 1 and 200`),
    check("notifications_reason_check", sql`char_length(reason) between 1 and 300`),
    check(
      "notifications_link_check", // An in-app path only: one leading slash, no "//" or backslash that a browser reads as another host.
      sql`link is null or (left(link, 1) = '/' and left(link, 2) <> '//' and strpos(link, chr(92)) = 0)`,
    ),
    check("notifications_dedupe_check", sql`char_length(dedupe_key) between 1 and 200`),
  ],
);

export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    notificationId: uuid("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(),
    status: text("status").notNull().default("pending"),
    /** Why it was skipped (quiet hours ended without a device, daily limit, ...). */
    outcomeCode: text("outcome_code"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ notificationId, channel, userId, sentAt }) => [
    uniqueIndex("notification_deliveries_channel").on(notificationId, channel),
    index("notification_deliveries_owner_sent").on(userId, sentAt),
    check("notification_deliveries_channel_check", oneOf("channel", CHANNELS)),
    check("notification_deliveries_status_check", oneOf("status", DELIVERY_STATUSES)),
    check(
      "notification_deliveries_outcome_check",
      sql.raw(`outcome_code is null or outcome_code ${CODE}`),
    ),
  ],
);

export const notificationRules = pgTable(
  "notification_rules",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    inApp: boolean("in_app").notNull(),
    push: boolean("push").notNull(),
    email: boolean("email").notNull(),
    minPriority: text("min_priority").notNull(),
    cooldownMinutes: integer("cooldown_minutes").notNull(),
    isMuted: boolean("is_muted").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, type }) => [
    uniqueIndex("notification_rules_owner_type").on(userId, type),
    check("notification_rules_type_check", sql.raw(`type ${CODE}`)),
    check("notification_rules_priority_check", oneOf("min_priority", PRIORITIES)),
    check("notification_rules_cooldown_check", sql`cooldown_minutes between 0 and 10080`),
  ],
);

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: primaryKey(),
    userId: ownerId().references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  ({ userId, endpoint }) => [
    uniqueIndex("push_subscriptions_owner_endpoint").on(userId, endpoint),
    check("push_subscriptions_endpoint_check", sql`endpoint ~ '^https://'`),
  ],
);
