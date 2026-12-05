/**
 * Needs-reply detection (PRD GML, PRO-1; ADR-058). Responsibility: from recent messages, the
 * threads whose latest message came from another person to the owner's inbox and has no later
 * message from the owner. Mailing lists, automated and no-reply senders never count. Finding a
 * thread never drafts anything (ACT-2). Public: NEEDS_REPLY_WINDOW_DAYS, findNeedsReply.
 */
import type { MailSummary } from "@/server/platform/gmail/types";

export const NEEDS_REPLY_WINDOW_DAYS = 14;

const DAY_MS = 86_400_000;
const AUTOMATED_SENDER = /^(?:no-?reply|do-?not-?reply|notifications?|mailer-daemon)@/iu;

export type NeedsReplyItem = {
  threadId: string;
  messageId: string;
  from: { name: string; email: string };
  subject: string;
  snippet: string;
  sentAt: string;
  /** Whole days since the message arrived. */
  waitingDays: number;
};

function latestByThread(messages: readonly MailSummary[]): MailSummary[] {
  const latest = new Map<string, MailSummary>();
  for (const message of messages) {
    const { threadId, sentAt } = message;
    const current = latest.get(threadId);
    if (current === undefined || Date.parse(sentAt) > Date.parse(current.sentAt)) {
      latest.set(threadId, message);
    }
  }
  return [...latest.values()];
}

function isWaiting(message: MailSummary, input: { ownerEmail: string; since: number }): boolean {
  const { from, labels, isAutomated, sentAt } = message;
  const { ownerEmail, since } = input;
  return (
    from.email.toLowerCase() !== ownerEmail.toLowerCase() &&
    labels.includes("INBOX") &&
    !isAutomated &&
    !AUTOMATED_SENDER.test(from.email) &&
    Date.parse(sentAt) >= since
  );
}

/** Threads waiting for the owner's reply, longest waiting first. */
export function findNeedsReply(input: {
  messages: readonly MailSummary[];
  ownerEmail: string;
  now: Date;
}): NeedsReplyItem[] {
  const { messages, ownerEmail, now } = input;
  const since = now.getTime() - NEEDS_REPLY_WINDOW_DAYS * DAY_MS;
  return latestByThread(messages)
    .filter((message) => isWaiting(message, { ownerEmail, since }))
    .sort((left, right) => Date.parse(left.sentAt) - Date.parse(right.sentAt))
    .map(({ threadId, id, from, subject, snippet, sentAt }) => ({
      threadId,
      messageId: id,
      from,
      subject,
      snippet,
      sentAt,
      waitingDays: Math.floor((now.getTime() - Date.parse(sentAt)) / DAY_MS),
    }));
}
