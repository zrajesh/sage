/**
 * Google Calendar contract (PRD CAL; ADR-059): what the Calendar integration needs from the
 * Calendar API, called with the Google integration's access token on the owner's primary calendar.
 * Event text written by others (invitations) is untrusted. Failures are ProviderError: "revoked"
 * (the token no longer works), "not_found" (no such event), "conflict" (the event changed since it
 * was read), "rate_limited" (a RateLimitError with the seconds until the limit resets, see
 * provider-rate-limit.ts) or a retryable code. Every call has a deadline in the real adapter.
 */
export type EventResponse = "accepted" | "tentative" | "declined" | "needs_action";

export type CalendarAttendee = { email: string; response: EventResponse };

export type CalendarEvent = {
  id: string;
  title: string;
  description: string;
  location: string;
  /** ISO date-time; for all-day events midnight UTC of the first day. */
  start: string;
  /** Exclusive end. */
  end: string;
  isAllDay: boolean;
  /** Free events (transparent) never conflict. */
  isBusy: boolean;
  status: "confirmed" | "tentative" | "cancelled";
  organizer: string;
  attendees: CalendarAttendee[];
  /** The owner's own answer to an invitation; "accepted" for events the owner organizes. */
  ownResponse: EventResponse;
  /** Changes when the event changes; an update must name the version it was based on. */
  etag: string;
  /** The provider's page for this event (Google's `htmlLink`). Outside data: check before linking. */
  link: string;
};

export type EventInput = {
  title: string;
  description: string;
  location: string;
  start: string;
  end: string;
  attendees: string[];
};

/** Fields to change; absent or undefined fields stay as they are. */
export type EventChanges = { [Field in keyof EventInput]?: EventInput[Field] | undefined };

export type CalendarRef = { token: string };

export type CalendarApi = {
  readonly id: string;
  /** Events overlapping [from, to), ordered by start, cancelled ones included. */
  listEvents(input: CalendarRef & { from: string; to: string }): Promise<CalendarEvent[]>;
  getEvent(input: CalendarRef & { id: string }): Promise<CalendarEvent>;
  createEvent(input: CalendarRef & { event: EventInput }): Promise<CalendarEvent>;
  /** Fails with "conflict" when the event's etag is no longer `etag`. */
  updateEvent(
    input: CalendarRef & { id: string; etag: string; changes: EventChanges },
  ): Promise<CalendarEvent>;
  cancelEvent(input: CalendarRef & { id: string; etag: string }): Promise<void>;
};
