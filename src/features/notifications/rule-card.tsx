"use client";
/**
 * One notification type's rule (design 04 section 20): channel switches (In-app, Push, Email),
 * priority threshold for push and email, cooldown, and mute. Each change saves at once.
 * Public: RuleCard.
 */
import { useId } from "react";
import { Switch } from "@/components/ui/controls";
import { Field, Select } from "@/components/ui/field";
import { Card } from "@/components/ui/surface";
import {
  NOTIFICATION_TYPES,
  type NotificationPriority,
  type NotificationRule,
  type UpdateNotificationRuleBody,
} from "@/contracts/notifications";

const THRESHOLDS = [
  { value: "low", label: "Every priority" },
  { value: "normal", label: "Normal and above" },
  { value: "high", label: "High and above" },
  { value: "urgent", label: "Urgent only" },
] as const;

const COOLDOWNS = [
  { value: "0", label: "No cooldown" },
  { value: "1", label: "1 minute" },
  { value: "15", label: "15 minutes" },
  { value: "60", label: "1 hour" },
  { value: "240", label: "4 hours" },
  { value: "1440", label: "1 day" },
  { value: "10080", label: "1 week" },
] as const;

type CooldownValue = (typeof COOLDOWNS)[number]["value"];

function cooldownOf(minutes: number): CooldownValue {
  return COOLDOWNS.find(({ value }) => Number(value) === minutes)?.value ?? "60";
}

type Props = { rule: NotificationRule; onChange: (change: UpdateNotificationRuleBody) => void };

export function RuleCard({ rule, onChange }: Props) {
  const { type, inApp, push, email, minPriority, cooldownMinutes, isMuted } = rule;
  const { label, description } = NOTIFICATION_TYPES[type];
  const thresholdId = useId();
  const cooldownId = useId();
  return (
    <Card title={label} description={description}>
      <div className="flex flex-col gap-1">
        <Switch
          label="Muted"
          checked={isMuted}
          onChange={(on) => {
            onChange({ isMuted: on });
          }}
        />
        <Switch
          label="In-app"
          checked={inApp}
          onChange={(on) => {
            onChange({ inApp: on });
          }}
        />
        <Switch
          label="Push"
          checked={push}
          onChange={(on) => {
            onChange({ push: on });
          }}
        />
        <Switch
          label="Email"
          checked={email}
          onChange={(on) => {
            onChange({ email: on });
          }}
        />
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field id={thresholdId} label="Push and email for">
          <Select
            id={thresholdId}
            value={minPriority}
            options={THRESHOLDS}
            onChange={(value: NotificationPriority) => {
              onChange({ minPriority: value });
            }}
          />
        </Field>
        <Field id={cooldownId} label="Same item again after">
          <Select
            id={cooldownId}
            value={cooldownOf(cooldownMinutes)}
            options={COOLDOWNS}
            onChange={(value) => {
              onChange({ cooldownMinutes: Number(value) });
            }}
          />
        </Field>
      </div>
    </Card>
  );
}
