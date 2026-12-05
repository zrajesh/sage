/**
 * Calendar conflicts and upcoming meetings (PRD CAL; ADR-059). Responsibility: which of the
 * owner's events overlap, and which start soon enough to warn about. Only events that hold the
 * owner's time count: confirmed or tentative, busy, timed (not all-day) and not declined.
 * Public: findConflicts, upcomingMeetings, holdsTime, types EventBrief, Conflict.
 */
import type { CalendarEvent } from "@/server/platform/calendar/types";

export type EventBrief = { id: string; title: string; start: string; end: string };

export type Conflict = { first: EventBrief; second: EventBrief; overlapMinutes: number };

function brief(event: CalendarEvent): EventBrief {
  const { id, title, start, end } = event;
  return { id, title, start, end };
}

export function holdsTime(event: CalendarEvent): boolean {
  const { status, isBusy, isAllDay, ownResponse } = event;
  return status !== "cancelled" && isBusy && !isAllDay && ownResponse !== "declined";
}

/** Every overlapping pair, in start order (events that only touch do not overlap). */
export function findConflicts(events: readonly CalendarEvent[]): Conflict[] {
  const timed = events
    .filter(holdsTime)
    .map((event) => {
      const { start, end } = event;
      return { brief: brief(event), startMs: Date.parse(start), endMs: Date.parse(end) };
    })
    .sort((left, right) => left.startMs - right.startMs);
  const conflicts: Conflict[] = [];
  timed.forEach(({ brief: first, endMs: firstEnd }, index) => {
    for (const { brief: second, startMs, endMs } of timed.slice(index + 1)) {
      if (startMs >= firstEnd) {
        break;
      }
      const overlapMs = Math.min(firstEnd, endMs) - startMs;
      conflicts.push({ first, second, overlapMinutes: Math.round(overlapMs / 60_000) });
    }
  });
  return conflicts;
}

/** Events that hold the owner's time and start in [now, now + minutes) (for meeting warnings). */
export function upcomingMeetings(
  events: readonly CalendarEvent[],
  input: { now: Date; minutes: number },
): EventBrief[] {
  const { now, minutes } = input;
  const from = now.getTime();
  const to = from + minutes * 60_000;
  return events
    .filter((event) => {
      const start = Date.parse(event.start);
      return holdsTime(event) && start >= from && start < to;
    })
    .map(brief);
}
