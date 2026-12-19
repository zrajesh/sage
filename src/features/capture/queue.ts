/**
 * Offline capture queue (architecture 05 section 9). Responsibility: keep captures that could not
 * be sent yet on this device, each with the id that becomes its Idempotency-Key, so sending it
 * again never makes a second record. Each capture belongs to the owner who wrote it: another
 * account signed in on the same device never sees or sends it, and writing one owner's queue keeps
 * the others' captures. Sign-out clears it (shell/sign-out). Storage can be blocked or hold
 * anything, so every read is validated and every write reports whether it worked.
 * Public: CAPTURE_KEY, CAPTURE_KINDS, type CaptureKind, type CaptureItem, parseQueue, readQueue,
 * writeQueue, newCapture, sharedText.
 */
import * as z from "zod/mini";

export const CAPTURE_KEY = "sage-capture-queue";

export const CAPTURE_KINDS = ["note", "task", "ask"] as const;
export type CaptureKind = (typeof CAPTURE_KINDS)[number];

/** Longest capture kept or sent, matching the task description limit. */
export const MAX_CAPTURE_LENGTH = 10000;

const itemSchema = z.object({
  id: z.uuid(),
  /** The signed-in owner who wrote it; only that owner's session sends it. */
  ownerId: z.uuid(),
  kind: z.enum(["note", "task"]),
  text: z.string().check(z.trim(), z.minLength(1), z.maxLength(MAX_CAPTURE_LENGTH)),
  projectId: z.nullable(z.uuid()),
  at: z.iso.datetime(),
  /** Why the server refused it; a refused capture waits for the owner instead of being retried. */
  failure: z.nullable(z.string().check(z.maxLength(500))),
});

/** Ask Sage needs the network, so only notes and tasks are queued. */
export type CaptureItem = z.infer<typeof itemSchema>;

export function newCapture(input: {
  ownerId: string;
  kind: "note" | "task";
  text: string;
  projectId: string | null;
}): CaptureItem {
  const { ownerId, kind, text, projectId } = input;
  const at = new Date().toISOString();
  const id = crypto.randomUUID();
  return { id, ownerId, kind, text: text.trim(), projectId, at, failure: null };
}

/**
 * Every valid capture in storage, whoever wrote it. Entries without an owner (kept by builds before
 * captures had one) are dropped: no session could prove they are its own.
 */
function parseAll(raw: string | null): CaptureItem[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return (parsed as unknown[]).flatMap((entry): CaptureItem[] => {
    const { success, data } = itemSchema.safeParse(entry);
    return success ? [data] : [];
  });
}

/** The owner's captures in what storage holds. */
export function parseQueue(raw: string | null, ownerId: string): CaptureItem[] {
  return parseAll(raw).filter((item) => item.ownerId === ownerId);
}

function storedRaw(): string | null {
  try {
    return window.localStorage.getItem(CAPTURE_KEY);
  } catch {
    return null;
  }
}

export function readQueue(ownerId: string): CaptureItem[] {
  return parseQueue(storedRaw(), ownerId);
}

/**
 * Saves the owner's queue, keeping other owners' captures (removing the key when nothing is left);
 * false when storage is blocked or full.
 */
export function writeQueue(ownerId: string, items: readonly CaptureItem[]): boolean {
  try {
    const others = parseAll(storedRaw()).filter((item) => item.ownerId !== ownerId);
    const all = [...others, ...items];
    if (all.length === 0) {
      window.localStorage.removeItem(CAPTURE_KEY);
    } else {
      window.localStorage.setItem(CAPTURE_KEY, JSON.stringify(all));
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
