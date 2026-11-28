/** Google contract: read-only calendar and mail summaries. */
export type CalendarEvent = { id: string; title: string; startsAt: string; endsAt: string };
export type MailSummary = { id: string; from: string; subject: string; body: string };

export type GoogleProvider = {
  readonly id: string;
  listEvents(range: { from: string; to: string }): Promise<CalendarEvent[]>;
  listMessages(): Promise<MailSummary[]>;
};
