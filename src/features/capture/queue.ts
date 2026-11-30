/**
 * Offline capture queue (architecture 05 section 9). Responsibility: keep captures that could not
 * be sent yet on this device, each with the id that becomes its Idempotency-Key, so sending it
 * again never makes a second record. Sign-out clears it (shell/sign-out). Storage can be blocked
 * or hold anything, so every read is validated and every write reports whether it worked.
 * Public: CAPTURE_KEY, CAPTURE_KINDS, type CaptureKind, type CaptureItem, parseQueue, readQueue,
 * writeQueue, newCapture, sharedText.
 */
import { z } from "zod";

export const CAPTURE_KEY = "sage-capture-queue";

export const CAPTURE_KINDS = ["note", "task", "ask"] as const;
export type CaptureKind = (typeof CAPTURE_KINDS)[number];

/** Longest capture kept or sent, matching the task description limit. */
export const MAX_CAPTURE_LENGTH = 10000;

const itemSchema = z.object({
  id: z.uuid(),
  kind: z.enum(["note", "task"]),
  text: z.string().trim().min(1).max(MAX_CAPTURE_LENGTH),
  projectId: z.uuid().nullable(),
  at: z.iso.datetime(),
  /** Why the server refused it; a refused capture waits for the owner instead of being retried. */
  failure: z.string().max(500).nullable(),
});

/** Ask Sage needs the network, so only notes and tasks are queued. */
export type CaptureItem = z.infer<typeof itemSchema>;

/** Before this queue existed a capture was kept as `{ text, at }`; those become notes. */
const legacySchema = z.object({ text: z.string().trim().min(1).max(MAX_CAPTURE_LENGTH) });

export function newCapture(input: {
  kind: "note" | "task";
  text: string;
  projectId: string | null;
}): CaptureItem {
  const { kind, text, projectId } = input;
  const at = new Date().toISOString();
  return { id: crypto.randomUUID(), kind, text: text.trim(), projectId, at, failure: null };
}

export function parseQueue(raw: string | null): CaptureItem[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return (parsed as unknown[]).flatMap((entry): CaptureItem[] => {
    const { success: isItem, data: current } = itemSchema.safeParse(entry);
    if (isItem) return [current];
    const { success: isLegacy, data: legacy } = legacySchema.safeParse(entry);
    if (!isLegacy) return [];
    return [newCapture({ kind: "note", text: legacy.text, projectId: null })];
  });
}

export function readQueue(): CaptureItem[] {
  try {
    return parseQueue(window.localStorage.getItem(CAPTURE_KEY));
  } catch {
    return [];
  }
}

/** Saves the queue (removing the key when empty); false when storage is blocked or full. */
export function writeQueue(items: readonly CaptureItem[]): boolean {
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(CAPTURE_KEY);
    } else {
      window.localStorage.setItem(CAPTURE_KEY, JSON.stringify(items));
    }
    window.dispatchEvent(new Event(QUEUE_CHANGED));
    return true;
  } catch {
    return false;
  }
}

/** Fired on this window whenever the queue is written, so lists of waiting captures refresh. */
export const QUEUE_CHANGED = "sage-capture-queue-changed";

/** Joins what another app shared (title, text, link) into one capture, without repeats. */
export function sharedText(parts: readonly (string | undefined)[]): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const part of parts) {
    const trimmed = part?.trim() ?? "";
    if (trimmed === "" || seen.has(trimmed)) continue;
    if (lines.some((line) => line.includes(trimmed))) continue;
    seen.add(trimmed);
    lines.push(trimmed);
  }
  return lines.join("\n").slice(0, MAX_CAPTURE_LENGTH);
}
