"use client";
/**
 * Sync of queued captures. Responsibility: send what waits on this device when the shell loads and
 * whenever the browser comes back online, one at a time and oldest first, and let screens show
 * what is still waiting. A refused capture stays, marked with the reason, until the owner
 * discards it. Public: flushQueue, saveCapture, useCaptureSync, useQueuedCaptures,
 * discardCapture, type SaveOutcome.
 */
import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  CAPTURE_KEY,
  QUEUE_CHANGED,
  newCapture,
  parseQueue,
  readQueue,
  writeQueue,
  type CaptureItem,
} from "./queue";
import { sendCapture } from "./send";

let running: Promise<void> | undefined;

function update(id: string, change: (item: CaptureItem) => CaptureItem | undefined): void {
  const next = readQueue().flatMap((item) => {
    if (item.id !== id) return [item];
    const changed = change(item);
    return changed === undefined ? [] : [changed];
  });
  writeQueue(next);
}

async function flushOnce(): Promise<void> {
  const items = readQueue();
  // Saving first fixes the ids of entries kept in the older format, so they can be removed.
  if (items.length > 0) writeQueue(items);
  for (const item of items) {
    const { id, failure } = item;
    if (failure !== null) continue;
    const outcome = await sendCapture(item);
    if (outcome.kind === "retry") return; // offline or busy: the rest waits too
    if (outcome.kind === "sent") {
      update(id, () => undefined);
    } else {
      const { message } = outcome;
      update(id, (kept) => ({ ...kept, failure: message }));
    }
  }
}

/** Sends every waiting capture; concurrent calls share one pass. */
export async function flushQueue(): Promise<void> {
  running ??= flushOnce().finally(() => {
    running = undefined;
  });
  await running;
}

export type SaveOutcome =
  | { kind: "sent"; href: string }
  | { kind: "queued" }
  | { kind: "refused"; message: string }
  | { kind: "not_saved" };

/**
 * Saves a note or task: sent now when possible, otherwise kept on this device to sync later.
 * `not_saved` means it could neither be sent nor kept, so the text must stay in the form.
 */
export async function saveCapture(input: {
  kind: "note" | "task";
  text: string;
  projectId: string | null;
}): Promise<SaveOutcome> {
  const item = newCapture(input);
  const isOnline = typeof navigator === "undefined" || navigator.onLine;
  if (isOnline) {
    const outcome = await sendCapture(item);
    if (outcome.kind !== "retry") return outcome;
  }
  return writeQueue([...readQueue(), item]) ? { kind: "queued" } : { kind: "not_saved" };
}

export function discardCapture(id: string): void {
  update(id, () => undefined);
}

/** Mounted once in the signed-in shell. */
export function useCaptureSync(): void {
  useEffect(() => {
    const flush = () => void flushQueue();
    flush();
    window.addEventListener("online", flush);
    return () => {
      window.removeEventListener("online", flush);
    };
  }, []);
}

function subscribe(onChange: () => void): () => void {
  const onStorage = ({ key }: StorageEvent) => {
    if (key === CAPTURE_KEY || key === null) onChange();
  };
  window.addEventListener(QUEUE_CHANGED, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(QUEUE_CHANGED, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function snapshot(): string | null {
  try {
    return window.localStorage.getItem(CAPTURE_KEY);
  } catch {
    return null;
  }
}

/** Captures still on this device; empty while rendering on the server. */
export function useQueuedCaptures(): CaptureItem[] {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  return useMemo(() => parseQueue(raw), [raw]);
}
