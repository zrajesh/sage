/**
 * Gmail integration (PRD GML; ACT; ADR-058). Responsibility: every read of the owner's mailbox and
 * the one way to send. Reads need the Google integration's token (refreshed by the framework); the
 * tool executor has already checked the Gmail source is on (ACT-4). A reply is prepared inside
 * Sage and changes nothing; sending needs the "gmail.send" grant and, through the executor, the
 * owner's approval of the exact recipients, subject and body (ACT-3). Provider calls run outside
 * transactions; provider failures never echo provider text.
 * Public: GmailDeps, searchMail, readMessage, readThread, listNeedsReply, prepareReply, sendMail.
 */
import { hasGrantedScope, type AccessResult } from "@/server/modules/integrations/service";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { ProviderError } from "@/server/platform/errors";
import type {
  GmailApi,
  MailMessage,
  MailSummary,
  MailThread,
  OutgoingMail,
} from "@/server/platform/gmail/types";
import { errors } from "@/server/platform/http/api-error";
import { findNeedsReply, NEEDS_REPLY_WINDOW_DAYS, type NeedsReplyItem } from "./needs-reply";

export type GmailDeps = {
  db: Db;
  userId: string;
  api: GmailApi;
  /** The Google integration's current access token (refreshed when needed), or why there is none. */
  accessToken: () => Promise<AccessResult>;
  now: () => Date;
};

const RECONNECT = "Connect Google again to use Gmail.";
/** How many recent messages the needs-reply check reads; enough for two weeks of personal mail. */
const NEEDS_REPLY_SCAN_LIMIT = 200;

async function tokenOf(deps: GmailDeps): Promise<string> {
  const { status, accessToken, reason } = await deps.accessToken();
  if (status === "ok") {
    return accessToken;
  }
  if (reason === "provider_unavailable") {
    throw errors.unavailable();
  }
  throw errors.conflict("integration_unavailable", RECONNECT);
}

/** Maps provider failures to API errors that are safe to show; never echoes provider text. */
async function provider<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (!(error instanceof ProviderError)) {
      throw error;
    }
    if (error.code === "not_found") {
      throw errors.notFound();
    }
    if (error.code === "revoked") {
      throw errors.conflict("integration_unavailable", RECONNECT);
    }
    throw errors.unavailable();
  }
}

export async function searchMail(
  deps: GmailDeps,
  input: { query: string; limit: number },
): Promise<MailSummary[]> {
  const token = await tokenOf(deps);
  return await provider(deps.api.searchMessages({ token, ...input }));
}

export async function readMessage(deps: GmailDeps, id: string): Promise<MailMessage> {
  const token = await tokenOf(deps);
  return await provider(deps.api.getMessage({ token, id }));
}

export async function readThread(deps: GmailDeps, id: string): Promise<MailThread> {
  const token = await tokenOf(deps);
  return await provider(deps.api.getThread({ token, id }));
}

/** Threads from the last two weeks that wait for the owner's reply (finding them drafts nothing). */
export async function listNeedsReply(deps: GmailDeps): Promise<NeedsReplyItem[]> {
  const { api, now } = deps;
  const token = await tokenOf(deps);
  const { email } = await provider(api.getProfile({ token }));
  const messages = await provider(
    api.searchMessages({
      token,
      query: `newer_than:${String(NEEDS_REPLY_WINDOW_DAYS)}d`,
      limit: NEEDS_REPLY_SCAN_LIMIT,
    }),
  );
  return findNeedsReply({ messages, ownerEmail: email, now: now() });
}

function replySubject(subject: string): string {
  return /^re:/iu.test(subject.trim()) ? subject.trim() : `Re: ${subject.trim()}`;
}

/**
 * A reply to one message, addressed to its sender in the same thread. Prepared inside Sage only:
 * the recipient comes from the message's sender, never from text inside the message.
 */
export async function prepareReply(
  deps: GmailDeps,
  input: { messageId: string; body: string },
): Promise<Required<OutgoingMail>> {
  const { messageId, body } = input;
  const message = await readMessage(deps, messageId);
  const { from, subject, threadId, messageIdHeader } = message;
  return {
    to: [from.email],
    subject: replySubject(subject),
    body,
    threadId,
    inReplyTo: messageIdHeader,
  };
}

/** Sends exactly `mail`. Callers reach this only through an approved tool call (ACT-3). */
export async function sendMail(
  deps: GmailDeps,
  mail: OutgoingMail,
): Promise<{ id: string; threadId: string }> {
  const { db, userId, api } = deps;
  const canSend = await withOwner(db, userId, (tx) =>
    hasGrantedScope(tx, { provider: "google", scope: "gmail.send" }),
  );
  if (!canSend) {
    throw errors.conflict("send_not_granted", "Connect Google again and allow sending mail.");
  }
  const token = await tokenOf(deps);
  return await provider(api.sendMessage({ token, mail }));
}
