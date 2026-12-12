"use client";
/**
 * Notification delivery settings shared by Settings and the rules page (ACC-4, NTF-2; design 04
 * sections 20 and 21): this device's push, quiet hours, daily limit, email address and "Send test
 * notification". Every change saves at once and says "Saved"; a failed save reloads the truth.
 * Public: DeliverySection.
 */
import { useState } from "react";
import { useToast } from "@/components/ui/toast";
import type {
  NotificationSettings,
  UpdateNotificationPreferencesBody,
} from "@/contracts/notifications";
import { savePreferences, sendTest } from "./api";
import { DeliveryCard } from "./delivery-card";
import { PushDeviceCard } from "./push-device-card";

const TEST_MESSAGES = {
  sent: { tone: "success", title: "Test notification sent" },
  cooldown: { tone: "neutral", title: "A test was just sent. Try again in a minute." },
  failed: { tone: "danger", title: "Could not send a test. Try again." },
} as const;

export function DeliverySection(props: {
  settings: NotificationSettings;
  update: (change: (settings: NotificationSettings) => NotificationSettings) => void;
  reload: () => void;
}) {
  const { settings, update, reload } = props;
  const { preferences, pushDevices, pushPublicKey } = settings;
  const [isTesting, setIsTesting] = useState(false);
  const toast = useToast();
  const changePreferences = async (change: UpdateNotificationPreferencesBody) => {
    const next = await savePreferences(change);
    if (next !== null) update((current) => ({ ...current, preferences: next }));
    toast(
      next !== null
        ? { tone: "success", title: "Saved" }
        : { tone: "danger", title: "Could not save" },
    );
    if (next === null) reload();
  };
  const test = async () => {
    setIsTesting(true);
    toast(TEST_MESSAGES[await sendTest()]);
    setIsTesting(false);
  };
  return (
    <>
      <PushDeviceCard publicKey={pushPublicKey} onChanged={reload} />
      <DeliveryCard
        preferences={preferences}
        pushDevices={pushDevices}
        onChange={(change) => void changePreferences(change)}
        onTest={() => void test()}
        isTesting={isTesting}
      />
    </>
  );
}
