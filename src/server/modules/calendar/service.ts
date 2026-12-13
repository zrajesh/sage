/**
 * Google Calendar integration (PRD CAL; ACT; ADR-059). Responsibility: reading the owner's primary
 * calendar, conflicts, meetings about to start, and the only ways to change it. Reads need the
 * Google integration's token; the tool executor has already checked the Calendar source is on
 * (ACT-4). Changes need the "calendar.events" grant and, through the executor, the owner's approval
 * of the exact change; an update or cancel names the version it was based on, so a change made
 * elsewhere in between is refused instead of overwritten. Provider failures never echo provider text.
 * Public: CalendarDeps, MAX_RANGE_DAYS, listEvents, listConflicts, listUpcoming, createEvent,
 * updateEvent, cancelEvent.
 */
import { callProvider, tokenOrThrow } from "@/server/modules/integrations/provider-call";
import { hasGrantedScope, type AccessResult } from "@/server/modules/integrations/service";
import type {
  CalendarApi,
  CalendarEvent,
  EventChanges,
  EventInput,
} from "@/server/platform/calendar/types";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { errors } from "@/server/platform/http/api-error";
import { findConflicts, upcomingMeetings, type Conflict, type EventBrief } from "./conflicts";

export type CalendarDeps = {
  db: Db;
  userId: string;
  api: CalendarApi;
  /** The Google integration's current access token (refreshed when needed), or why there is none. */
  accessToken: () => Promise<AccessResult>;
  /** Records that the provider refused the credential (PRD INT: the connection then needs reconnecting). */
  onRevoked?: () => Promise<void>;
  now: () => Date;
  /** When aborted (a caller's time limit), no further provider call is made. */
  signal?: AbortSignal;
};

export const MAX_RANGE_DAYS = 31;

const DAY_MS = 86_400_000;
const MESSAGES = {
  service: "Google Calendar",
  reconnect: "Connect Google again to use Calendar.",
  conflict: {
    code: "calendar_changed",
    message: "The event changed since Sage read it. Read it again before changing it.",
  },
};

type Range = { from: string; to: string };

async function tokenOf(deps: CalendarDeps): Promise<string> {
  return await tokenOrThrow(deps.accessToken, MESSAGES);
}

function provider<T>(deps: CalendarDeps, call: () => Promise<T>): Promise<T> {
  const { signal, onRevoked } = deps;
  signal?.throwIfAborted();
  return callProvider(call(), MESSAGES, onRevoked);
}

function checkRange(range: Range): void {
  const { from, to } = range;
  const span = Date.parse(to) - Date.parse(from);
  if (!(span > 0 && span <= MAX_RANGE_DAYS * DAY_MS)) {
    throw errors.invalidInput(`Choose a range up to ${String(MAX_RANGE_DAYS)} days.`);
  }
}

/** Events overlapping the range, cancelled ones left out. */
export async function listEvents(deps: CalendarDeps, range: Range): Promise<CalendarEvent[]> {
  checkRange(range);
  const token = await tokenOf(deps);
  const events = await provider(deps, () => deps.api.listEvents({ token, ...range }));
  return events.filter(({ status }) => status !== "cancelled");
}

export async function listConflicts(deps: CalendarDeps, range: Range): Promise<Conflict[]> {
  return findConflicts(await listEvents(deps, range));
}

/** Meetings that start within the next `minutes` (warnings before meetings). */
export async function listUpcoming(deps: CalendarDeps, minutes: number): Promise<EventBrief[]> {
  const now = deps.now();
  const to = new Date(now.getTime() + minutes * 60_000);
  const events = await listEvents(deps, { from: now.toISOString(), to: to.toISOString() });
  return upcomingMeetings(events, { now, minutes });
}

async function writeToken(deps: CalendarDeps): Promise<string> {
  const { db, userId } = deps;
  const canWrite = await withOwner(db, userId, (tx) =>
    hasGrantedScope(tx, { provider: "google", scope: "calendar.events" }),
  );
  if (!canWrite) {
    throw errors.conflict(
      "write_not_granted",
      "Connect Google again and allow changing calendar events.",
    );
  }
  return await tokenOf(deps);
}

/** Creates exactly `event`. Callers reach this only through an approved tool call (ACT-3). */
export async function createEvent(deps: CalendarDeps, event: EventInput): Promise<CalendarEvent> {
  const token = await writeToken(deps);
  return await provider(deps, () => deps.api.createEvent({ token, event }));
}

/** Applies exactly `changes` to the version `etag` of the event; a newer version is refused. */
export async function updateEvent(
  deps: CalendarDeps,
  input: { id: string; etag: string; changes: EventChanges },
): Promise<CalendarEvent> {
  const token = await writeToken(deps);
  return await provider(deps, () => deps.api.updateEvent({ token, ...input }));
}

export async function cancelEvent(
  deps: CalendarDeps,
  input: { id: string; etag: string },
): Promise<void> {
  const token = await writeToken(deps);
  await provider(deps, () => deps.api.cancelEvent({ token, ...input }));
}
