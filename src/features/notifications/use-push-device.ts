"use client";
/**
 * Push on this device (design 04 section 20, architecture 05 section 9). Responsibility: find out
 * whether this browser can get push and whether it already does, and turn it on or off. Permission
 * is only ever asked from the owner's "Turn on" click. Public: usePushDevice, type PushDeviceState.
 */
import { useCallback, useEffect, useState } from "react";
import { pushSubscriptionBodySchema } from "@/contracts/notifications";
import { removePushDevice, savePushDevice } from "./api";

export type PushDeviceState = "checking" | "unsupported" | "blocked" | "off" | "on";

function isSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** The installed app's worker; absent in development builds or before it first registers. */
async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  return await navigator.serviceWorker.getRegistration("/").catch(() => undefined);
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function currentState(): Promise<PushDeviceState> {
  if (!isSupported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const worker = await registration();
  if (worker === undefined) return "unsupported";
  const subscription = await worker.pushManager.getSubscription().catch(() => null);
  return subscription === null ? "off" : "on";
}

/** Asks for permission, subscribes and tells the server. Returns the state it ended in. */
async function subscribe(publicKey: string): Promise<PushDeviceState | "failed"> {
  if ((await Notification.requestPermission()) !== "granted") {
    return Notification.permission === "denied" ? "blocked" : "off";
  }
  const worker = await registration();
  if (worker === undefined) return "unsupported";
  const subscription = await worker.pushManager
    .subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
    .catch(() => null);
  if (subscription === null) return "failed";
  const { success, data } = pushSubscriptionBodySchema.safeParse(subscription.toJSON());
  if (success && (await savePushDevice(data))) return "on";
  await subscription.unsubscribe().catch(() => false);
  return "failed";
}

async function unsubscribe(): Promise<boolean> {
  const subscription = await (await registration())?.pushManager.getSubscription();
  if (subscription === undefined || subscription === null) return true;
  if (!(await removePushDevice(subscription.endpoint))) return false;
  return await subscription.unsubscribe().catch(() => false);
}

export function usePushDevice(input: { publicKey: string; onChanged: () => void }) {
  const { publicKey, onChanged } = input;
  const [state, setState] = useState<PushDeviceState>("checking");
  const [isBusy, setIsBusy] = useState(false);
  useEffect(() => {
    void currentState().then(setState);
  }, []);
  const turnOn = useCallback(async (): Promise<boolean> => {
    setIsBusy(true);
    const next = await subscribe(publicKey);
    setIsBusy(false);
    if (next === "failed") return false;
    setState(next);
    if (next === "on") onChanged();
    return true;
  }, [publicKey, onChanged]);
  const turnOff = useCallback(async (): Promise<boolean> => {
    setIsBusy(true);
    const isDone = await unsubscribe();
    setIsBusy(false);
    if (!isDone) return false;
    setState("off");
    onChanged();
    return true;
  }, [onChanged]);
  return { state, isBusy, turnOn, turnOff };
}
