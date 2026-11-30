/**
 * Sending a capture to the server. Responsibility: turn a capture into the one request that
 * records it and say whether it was recorded, should be tried again later, or was refused.
 * A note becomes a plain-text document in Knowledge (in the project's collection when a project is
 * chosen); a repeat of the same text answers "duplicate", so a resend never makes a second copy.
 * A task goes through the tasks API with the capture id as its Idempotency-Key.
 * Plain fetch, not apiFetch: a background sync must not navigate away; an ended session is retried
 * after the owner signs in again. Public: sendCapture, noteFileName, type SendOutcome.
 */
import type { CaptureItem } from "./queue";

export type SendOutcome =
  { kind: "sent"; href: string } | { kind: "retry" } | { kind: "refused"; message: string };

const RETRY: SendOutcome = { kind: "retry" };
const NAME_WORDS = 60;

/** Status codes that say "not now" rather than "never": signed out, timeout, busy, server error. */
function isTemporary(status: number): boolean {
  return status === 401 || status === 408 || status === 409 || status === 429 || status >= 500;
}

function messageOf(body: unknown): string {
  if (typeof body === "object" && body !== null && "error" in body) {
    const { error } = body;
    if (typeof error === "object" && error !== null && "message" in error) {
      const { message } = error;
      if (typeof message === "string" && message !== "") return message;
    }
  }
  return "Sage could not save this capture.";
}

/** First line of the note, without characters file names cannot hold, as a `.txt` name. */
export function noteFileName(text: string): string {
  const firstLine = text.trim().split("\n")[0] ?? "";
  const cleaned = firstLine
    .replace(/[\\/:*?"<>|\t\r]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NAME_WORDS)
    .trim();
  return `${cleaned === "" ? "Note" : cleaned}.txt`;
}

type Answer = { kind: "answer"; status: number; ok: boolean; body: unknown } | { kind: "none" };

async function call(url: string, init: RequestInit): Promise<Answer> {
  const response = await fetch(url, init).catch(() => undefined);
  if (response === undefined) return { kind: "none" };
  const { status, ok } = response;
  const body: unknown = await response.json().catch(() => undefined);
  return { kind: "answer", status, ok, body };
}

function failureOf(answer: Answer): SendOutcome | undefined {
  if (answer.kind === "none") return RETRY;
  const { ok, status, body } = answer;
  if (ok) return undefined;
  return isTemporary(status) ? RETRY : { kind: "refused", message: messageOf(body) };
}

function idOf(answer: Answer): string {
  if (answer.kind !== "answer") return "";
  const { body } = answer;
  if (typeof body !== "object" || body === null || !("id" in body)) return "";
  const { id } = body;
  return typeof id === "string" ? id : "";
}

async function projectCollection(projectId: string): Promise<SendOutcome | string> {
  const answer = await call(`/api/v1/projects/${projectId}/collection`, { method: "POST" });
  const failed = failureOf(answer);
  if (failed !== undefined) return failed;
  const id = idOf(answer);
  return id === "" ? { kind: "refused", message: "That project has no documents folder." } : id;
}

async function sendNote(item: CaptureItem): Promise<SendOutcome> {
  const { text, projectId } = item;
  const form = new FormData();
  form.set("file", new File([text], noteFileName(text), { type: "text/plain" }));
  if (projectId !== null) {
    const collection = await projectCollection(projectId);
    if (typeof collection !== "string") return collection;
    form.set("collectionId", collection);
  }
  const answer = await call("/api/v1/knowledge/documents", { method: "POST", body: form });
  return failureOf(answer) ?? { kind: "sent", href: "/knowledge" };
}

/** The first line (up to 300 characters) is the title; anything longer or further is the description. */
function taskFields(text: string): { title: string; description: string } {
  const trimmed = text.trim();
  const [first = ""] = trimmed.split("\n");
  const title = first.trim().slice(0, 300);
  const description = trimmed === title ? "" : trimmed;
  return { title, description };
}

async function sendTask(item: CaptureItem): Promise<SendOutcome> {
  const { id, text, projectId } = item;
  const answer = await call("/api/v1/tasks", {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": id },
    body: JSON.stringify({ ...taskFields(text), projectId }),
  });
  const failed = failureOf(answer);
  if (failed !== undefined) return failed;
  const taskId = idOf(answer);
  return { kind: "sent", href: taskId === "" ? "/tasks" : `/tasks/${taskId}` };
}

export async function sendCapture(item: CaptureItem): Promise<SendOutcome> {
  return item.kind === "note" ? await sendNote(item) : await sendTask(item);
}
