"use client";
/**
 * Notifications page (design 04 section 20): the inbox with type and priority filters and a link
 * to the rules. Public: NotificationsScreen.
 */
import Link from "next/link";
import { useId, useState } from "react";
import { Field, Select } from "@/components/ui/field";
import {
  NOTIFICATION_PRIORITY_VALUES,
  NOTIFICATION_TYPE_VALUES,
  NOTIFICATION_TYPES,
  type NotificationPriority,
  type NotificationType,
} from "@/contracts/notifications";
import { NotificationInbox } from "./inbox";

const TYPE_OPTIONS = [
  { value: "any", label: "All types" },
  ...NOTIFICATION_TYPE_VALUES.map((type) => ({
    value: type,
    label: NOTIFICATION_TYPES[type].label,
  })),
] as const;

const PRIORITY_NAMES: Record<NotificationPriority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};

const PRIORITY_OPTIONS = [
  { value: "any", label: "All priorities" },
  ...NOTIFICATION_PRIORITY_VALUES.map((priority) => ({
    value: priority,
    label: PRIORITY_NAMES[priority],
  })),
] as const;

export function NotificationsScreen() {
  const [type, setType] = useState<NotificationType | "any">("any");
  const [priority, setPriority] = useState<NotificationPriority | "any">("any");
  const typeId = useId();
  const priorityId = useId();
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Notifications</h1>
        <Link
          href="/notifications/rules"
          className="inline-flex items-center text-sm text-accent underline-offset-2 hover:underline coarse:min-h-tap"
        >
          Rules and quiet hours
        </Link>
      </div>
      <div className="flex flex-wrap gap-3">
        <Field id={typeId} label="Type">
          <Select id={typeId} value={type} options={TYPE_OPTIONS} onChange={setType} />
        </Field>
        <Field id={priorityId} label="Priority">
          <Select
            id={priorityId}
            value={priority}
            options={PRIORITY_OPTIONS}
            onChange={setPriority}
          />
        </Field>
      </div>
      <NotificationInbox
        hasPullToRefresh
        filter={{
          type: type === "any" ? undefined : type,
          priority: priority === "any" ? undefined : priority,
        }}
      />
    </div>
  );
}
