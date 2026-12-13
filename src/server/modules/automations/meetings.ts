/**
 * Upcoming meeting triggers (AUT-1, ADR-113, ADR-115). Responsibility: the run instants for "a lead
 * time before a meeting starts", whether a stored run still matches a meeting when it wakes, and the
 * estimate. Pure: the calendar is read by the caller outside any transaction (meeting-reader.ts) and
 * handed in as meeting start instants. Meetings starting at the same instant share one run (the run
 * key is automation plus instant).
 * Public: MeetingStarts, MEETING_LOOKAHEAD_MS, meetingStartsOf, meetingInstants, meetingStillStarts,
 * meetingRunsPerMonth, MEETING_RUNS_CAP, isMeetingTrigger.
 */
import {
  LEAD_MINUTES_DEFAULT,
  LEAD_MINUTES_MAX,
  type AutomationTrigger,
  type EventTrigger,
} from "@/contracts/automations";
import { holdsTime } from "@/server/modules/calendar/conflicts";
import type { CalendarEvent } from "@/server/platform/calendar/types";

/** Start instants of the owner's meetings in a window, or "unavailable" when Calendar was not read. */
export type MeetingStarts = readonly Date[] | "unavailable";

const MINUTE_MS = 60_000;

/** How far past a window's end meetings are read, so the longest lead time is covered. */
export const MEETING_LOOKAHEAD_MS = LEAD_MINUTES_MAX * MINUTE_MS;

/** One an hour for 30 days: the estimate when Calendar cannot be read (ADR-113 point 4). */
export const MEETING_RUNS_CAP = 720;

const leadMsOf = ({ leadMinutes = LEAD_MINUTES_DEFAULT }: EventTrigger) => leadMinutes * MINUTE_MS;

export function isMeetingTrigger(
  trigger: AutomationTrigger,
): trigger is EventTrigger & { event: "upcoming_meeting" } {
  return "event" in trigger && trigger.event === "upcoming_meeting";
}

/**
 * The distinct start instants of events that are meetings: timed, busy, not cancelled and not
 * declined (the same rule as conflicts). All-day events have no start time to warn before.
 */
export function meetingStartsOf(events: readonly CalendarEvent[]): Date[] {
  const starts = new Set<number>();
  for (const event of events) {
    const at = Date.parse(event.start);
    if (holdsTime(event) && Number.isFinite(at)) starts.add(at);
  }
  return [...starts].sort((first, second) => first - second).map((at) => new Date(at));
}

/** The run instants in [from, to): each meeting's start minus the lead time. */
export function meetingInstants(input: {
  trigger: EventTrigger;
  starts: MeetingStarts;
  from: Date;
  to: Date;
}): Date[] {
  const { trigger, starts, from, to } = input;
  if (starts === "unavailable") return [];
  const leadMs = leadMsOf(trigger);
  const instants = new Set<number>();
  for (const start of starts) {
    const at = start.getTime() - leadMs;
    if (at >= from.getTime() && at < to.getTime()) instants.add(at);
  }
  return [...instants].sort((first, second) => first - second).map((at) => new Date(at));
}

/** Whether a run stored for `at` still has a meeting starting its lead time later. */
export function meetingStillStarts(input: {
  trigger: EventTrigger;
  starts: readonly Date[];
  at: Date;
}): boolean {
  const { trigger, starts, at } = input;
  const start = at.getTime() + leadMsOf(trigger);
  return starts.some((meeting) => meeting.getTime() === start);
}

/** The estimate: one run per distinct meeting start in the next 30 days, at most one an hour. */
export function meetingRunsPerMonth(starts: MeetingStarts): number {
  if (starts === "unavailable") return MEETING_RUNS_CAP;
  return Math.min(starts.length, MEETING_RUNS_CAP);
}
