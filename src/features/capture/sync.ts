"use client";
/**
 * Sync of queued captures. Responsibility: send what waits on this device when the shell loads and
 * whenever the browser comes back online, one at a time and oldest first, and let screens show
 * what is still waiting. A refused capture stays, marked with the reason, until the owner
 * discards it. Everything works on one owner's captures (queue.ts). Public: flushQueue,
 * saveCapture, useCaptureSync, useQueuedCaptures, discardCapture, type SaveOutcome.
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

function update(
  ref: { ownerId: string; id: string },
  change: (item: CaptureItem) => CaptureItem | undefined,
): void {
  const { ownerId, id } = ref;
  const next = readQueue(ownerId).flatMap((item) => {
    if (item.id !== id) return [item];
    const changed = change(item);
    return changed === undefined ? [] : [changed];
  });
  writeQueue(ownerId, next);
}

async function flushOnce(ownerId: string): Promise<void> {
  const items = readQueue(ownerId);
  for (const item of items) {
    const { id, failure } = item;
    if (failure !== null) continue;
    const outcome = await sendCapture(item);
    if (outcome.kind === "retry") return; // offline or busy: the rest waits too
    if (outcome.kind === "sent") {
      update({ ownerId, id }, () => undefined);
    } else {
      const { message } = outcome;
      update({ ownerId, id }, (kept) => ({ ...kept, failure: message }));
    }
  }
}

/** Sends every capture of this owner that waits; concurrent calls share one pass. */
export async function flushQueue(ownerId: string): Promise<void> {
  running ??= flushOnce(ownerId).finally(() => {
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
  ownerId: string;
  kind: "note" | "task";
  text: string;
  projectId: string | null;
}): Promise<SaveOutcome> {
  const { ownerId } = input;
  const item = newCapture(input);
  const isOnline = typeof navigator === "undefined" || navigator.onLine;
  if (isOnline) {
    const outcome = await sendCapture(item);
    if (outcome.kind !== "retry") return outcome;
  }
  const queue = [...readQueue(ownerId), item];
  return writeQueue(ownerId, queue) ? { kind: "queued" } : { kind: "not_saved" };
}

export function discardCapture(ref: { ownerId: string; id: string }): void {
  update(ref, () => undefined);
}

/** Mounted once in the signed-in shell, for the signed-in owner. */
export function useCaptureSync(ownerId: string): void {
  useEffect(() => {
    const flush = () => void flushQueue(ownerId);
    flush();
    window.addEventListener("online", flush);
    return () => {
      window.removeEventListener("online", flush);
    };
  }, [ownerId]);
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

/** The owner's captures still on this device; empty while rendering on the server. */
export function useQueuedCaptures(ownerId: string): CaptureItem[] {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  return useMemo(() => parseQueue(raw, ownerId), [raw, ownerId]);
}
