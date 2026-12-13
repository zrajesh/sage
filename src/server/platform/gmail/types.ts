/**
 * Gmail contract (PRD GML; ADR-058): what the Gmail integration needs from the Gmail API, called
 * with the Google integration's access token. Message text is third-party content: untrusted and
 * sensitive. Failures are ProviderError: "revoked" (the token no longer works), "not_found" (no
 * such message or thread, or one the token cannot see), "rate_limited" (a RateLimitError with the
 * seconds until the limit resets, see provider-rate-limit.ts) or a retryable code. Every call has a
 * deadline in the real adapter.
 */
export type MailAddress = { name: string; email: string };

/** A message without its body, as search results and thread overviews list it. */
export type MailSummary = {
  id: string;
  threadId: string;
  from: MailAddress;
  to: MailAddress[];
  subject: string;
  /** Provider snippet: the first characters of the body. */
  snippet: string;
  sentAt: string;
  labels: string[];
  /** Mailing lists and automated senders (List-Unsubscribe, Precedence: bulk, no-reply senders). */
  isAutomated: boolean;
};

export type MailMessage = MailSummary & {
  /** Plain-text body, cut to the body limit. */
  body: string;
  isTruncated: boolean;
  /** The Message-ID header, used to thread a reply. */
  messageIdHeader: string;
};

export type MailThread = { id: string; subject: string; messages: MailMessage[] };

export type OutgoingMail = {
  to: string[];
  subject: string;
  body: string;
  /** Present for a reply: the thread it belongs to and the message it answers. */
  threadId?: string | undefined;
  inReplyTo?: string | undefined;
};

export type MailRef = { token: string };

export type GmailApi = {
  readonly id: string;
  /** The address of the connected mailbox, so Sage can tell the owner's messages from others'. */
  getProfile(input: MailRef): Promise<{ email: string }>;
  /** Gmail search syntax; newest first, at most `limit` results. */
  searchMessages(input: MailRef & { query: string; limit: number }): Promise<MailSummary[]>;
  getMessage(input: MailRef & { id: string }): Promise<MailMessage>;
  getThread(input: MailRef & { id: string }): Promise<MailThread>;
  sendMessage(input: MailRef & { mail: OutgoingMail }): Promise<{ id: string; threadId: string }>;
};
