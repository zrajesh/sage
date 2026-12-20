/**
 * What the chat's one polite live region says when the reply phase changes (design 05, section 7):
 * "Sage is replying" and "Reply complete", never the streamed words. Failures and quota notices
 * announce themselves as alerts, so the region clears for them. Public: replyAnnouncement.
 */
import type { Phase } from "./run-reply";

type Kind = Phase["kind"];

/** The new announcement, or null to keep the current one. */
export function replyAnnouncement(previous: Kind, next: Kind): string | null {
  if (previous === next) return null;
  if (next === "streaming") return previous === "reconnecting" ? null : "Sage is replying";
  if (next === "reconnecting") return "Reconnecting";
  if (next === "stopped") return "Reply stopped";
  if (next === "failed" || next === "quota") return "";
  const wasAnswering = previous === "streaming" || previous === "reconnecting";
  return wasAnswering ? "Reply complete" : null;
}
