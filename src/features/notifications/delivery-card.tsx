"use client";
/**
 * Delivery preferences (design 04 sections 20 and 21): quiet hours, daily limit, email address,
 * push devices and "Send test notification". Times, numbers and the address save when the field
 * is left; the switch saves at once. Public: DeliveryCard.
 */
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/controls";
import { Field, TextInput } from "@/components/ui/field";
import { Card } from "@/components/ui/surface";
import {
  MAX_DAILY_LIMIT,
  type NotificationPreferences,
  type UpdateNotificationPreferencesBody,
} from "@/contracts/notifications";

type OnChange = (change: UpdateNotificationPreferencesBody) => void;
type QuietHours = NotificationPreferences["quietHours"];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function TimeField(props: {
  label: string;
  value: string;
  isDisabled: boolean;
  onSave: (time: string) => void;
}) {
  const { label, value, isDisabled, onSave } = props;
  const id = useId();
  return (
    <Field id={id} label={label}>
      <TextInput
        id={id}
        type="time"
        defaultValue={value}
        disabled={isDisabled}
        onBlur={({ target }) => {
          if (target.value !== "" && target.value !== value) onSave(target.value);
        }}
      />
    </Field>
  );
}

function QuietHoursFields({
  quietHours,
  onChange,
}: {
  quietHours: QuietHours;
  onChange: OnChange;
}) {
  const { isEnabled, start, end } = quietHours;
  const save = (change: Partial<QuietHours>) => {
    onChange({ quietHours: { ...quietHours, ...change } });
  };
  return (
    <>
      <Switch
        label="Quiet hours"
        checked={isEnabled}
        onChange={(on) => {
          save({ isEnabled: on });
        }}
      />
      <div className="grid grid-cols-2 gap-3">
        <TimeField
          label="From"
          value={start}
          isDisabled={!isEnabled}
          onSave={(time) => {
            save({ start: time });
          }}
        />
        <TimeField
          label="Until"
          value={end}
          isDisabled={!isEnabled}
          onSave={(time) => {
            save({ end: time });
          }}
        />
      </div>
    </>
  );
}

function DailyLimitField({ dailyLimit, onChange }: { dailyLimit: number; onChange: OnChange }) {
  const [limit, setLimit] = useState(String(dailyLimit));
  const id = useId();
  const value = Number(limit);
  const isValid = limit !== "" && Number.isInteger(value) && value >= 0 && value <= MAX_DAILY_LIMIT;
  return (
    <Field
      id={id}
      label="Daily limit"
      help="Push and email a day, in your time zone. Urgent items always go."
      {...(isValid ? {} : { error: `Enter a whole number from 0 to ${MAX_DAILY_LIMIT}.` })}
    >
      <TextInput
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        max={MAX_DAILY_LIMIT}
        value={limit}
        invalid={!isValid}
        onChange={({ target }) => {
          setLimit(target.value);
        }}
        onBlur={() => {
          if (isValid && value !== dailyLimit) onChange({ dailyLimit: value });
        }}
      />
    </Field>
  );
}

function EmailField({
  emailAddress,
  onChange,
}: {
  emailAddress: string | null;
  onChange: OnChange;
}) {
  const [address, setAddress] = useState(emailAddress ?? "");
  const id = useId();
  const isValid = address === "" || EMAIL.test(address);
  return (
    <Field
      id={id}
      label="Email address"
      optional
      help="Emails carry a short title and a link, never the content."
      {...(isValid ? {} : { error: "Enter an email address like name@example.com." })}
    >
      <TextInput
        id={id}
        type="email"
        autoComplete="email"
        value={address}
        invalid={!isValid}
        onChange={({ target }) => {
          setAddress(target.value.trim());
        }}
        onBlur={() => {
          const next = address === "" ? null : address;
          if (isValid && next !== emailAddress) onChange({ emailAddress: next });
        }}
      />
    </Field>
  );
}

type Props = {
  preferences: NotificationPreferences;
  pushDevices: number;
  onChange: OnChange;
  onTest: () => void;
  isTesting: boolean;
};

export function DeliveryCard({ preferences, pushDevices, onChange, onTest, isTesting }: Props) {
  const { quietHours, dailyLimit, emailAddress } = preferences;
  return (
    <Card
      title="Delivery"
      description="During quiet hours only urgent items are pushed or emailed; others wait until they end."
    >
      <div className="flex flex-col gap-4">
        <QuietHoursFields quietHours={quietHours} onChange={onChange} />
        <DailyLimitField dailyLimit={dailyLimit} onChange={onChange} />
        <EmailField emailAddress={emailAddress} onChange={onChange} />
        <p className="text-sm text-muted">
          {pushDevices === 0
            ? "No device receives push yet. Turning it on for this device comes with the installable app."
            : `Push goes to ${pushDevices} ${pushDevices === 1 ? "device" : "devices"}.`}
        </p>
        <Button size="sm" className="self-start" onClick={onTest} loading={isTesting}>
          Send test notification
        </Button>
      </div>
    </Card>
  );
}
