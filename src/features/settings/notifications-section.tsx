"use client";
/**
 * Settings Notifications section (ACC-4; design 04 section 21): channels on this device, quiet
 * hours, daily limit, email address and a test notification, plus the way to per-type channels.
 * Public: NotificationsSection.
 */
import Link from "next/link";
import { useCallback } from "react";
import { fetchSettings } from "@/features/notifications/api";
import { DeliverySection } from "@/features/notifications/delivery-section";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";

export function NotificationsSection() {
  const load = useCallback(() => fetchSettings(), []);
  const { view, reload, update } = useLoad(load);
  return (
    <LoadView view={view} what="notification settings" onRetry={() => void reload()}>
      {(settings) => (
        <>
          <DeliverySection settings={settings} update={update} reload={() => void reload()} />
          <Link
            href="/notifications/rules"
            className="inline-flex coarse:min-h-tap items-center self-start text-sm text-accent underline-offset-2 hover:underline"
          >
            Choose channels for each kind of notification
          </Link>
        </>
      )}
    </LoadView>
  );
}
