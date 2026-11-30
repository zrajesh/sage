"use client";
/**
 * Notification rules page (design 04 sections 20 and 21): delivery preferences, then one card per
 * notification type. Every change saves at once and says "Saved"; a failed save reloads the truth.
 * Public: NotificationRulesScreen.
 */
import Link from "next/link";
import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/toast";
import type {
  NotificationRule,
  NotificationSettings,
  UpdateNotificationPreferencesBody,
  UpdateNotificationRuleBody,
} from "@/contracts/notifications";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { fetchSettings, savePreferences, saveRule, sendTest } from "./api";
import { DeliveryCard } from "./delivery-card";
import { PushDeviceCard } from "./push-device-card";
import { RuleCard } from "./rule-card";

const TEST_MESSAGES = {
  sent: { tone: "success", title: "Test notification sent" },
  cooldown: { tone: "neutral", title: "A test was just sent. Try again in a minute." },
  failed: { tone: "danger", title: "Could not send a test. Try again." },
} as const;

/** The rule with the fields the change sets; fields left out keep their value. */
function merged(rule: NotificationRule, change: UpdateNotificationRuleBody): NotificationRule {
  const next = { ...rule };
  for (const [key, value] of Object.entries(change)) {
    if (value !== undefined) Object.assign(next, { [key]: value });
  }
  return next;
}

export function NotificationRulesScreen() {
  const load = useCallback(() => fetchSettings(), []);
  const { view, reload, update } = useLoad(load);
  const [isTesting, setIsTesting] = useState(false);
  const toast = useToast();

  const saved = (isDone: boolean) => {
    toast(
      isDone ? { tone: "success", title: "Saved" } : { tone: "danger", title: "Could not save" },
    );
    if (!isDone) void reload();
  };
  const changeRule = async (rule: NotificationRule, change: UpdateNotificationRuleBody) => {
    update((settings: NotificationSettings) => ({
      ...settings,
      rules: settings.rules.map((item) => (item.type === rule.type ? merged(item, change) : item)),
    }));
    saved(await saveRule(rule.type, change));
  };
  const changePreferences = async (change: UpdateNotificationPreferencesBody) => {
    const next = await savePreferences(change);
    if (next !== null) update((settings) => ({ ...settings, preferences: next }));
    saved(next !== null);
  };
  const test = async () => {
    setIsTesting(true);
    toast(TEST_MESSAGES[await sendTest()]);
    setIsTesting(false);
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Link
          href="/notifications"
          className="text-sm text-accent underline-offset-2 hover:underline"
        >
          Back to notifications
        </Link>
        <h1 className="text-2xl font-semibold">Notification rules</h1>
      </div>
      <LoadView view={view} what="notification settings" onRetry={() => void reload()}>
        {({ rules, preferences, pushDevices, pushPublicKey }) => (
          <>
            <PushDeviceCard publicKey={pushPublicKey} onChanged={() => void reload()} />
            <DeliveryCard
              preferences={preferences}
              pushDevices={pushDevices}
              onChange={(change) => void changePreferences(change)}
              onTest={() => void test()}
              isTesting={isTesting}
            />
            <h2 className="mt-2 text-lg font-semibold">Types</h2>
            {rules.map((rule) => (
              <RuleCard
                key={rule.type}
                rule={rule}
                onChange={(change) => void changeRule(rule, change)}
              />
            ))}
          </>
        )}
      </LoadView>
    </div>
  );
}
