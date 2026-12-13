import { describe, expect, it } from "vitest";
import type { CalendarEvent } from "@/server/platform/calendar/types";
import {
  meetingInstants,
  meetingRunsPerMonth,
  meetingStartsOf,
  meetingStillStarts,
} from "./meetings";

const trigger = { type: "event", event: "upcoming_meeting", leadMinutes: 15 } as const;

function event(start: string, changes: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    ...{ id: start, title: "Synthetic", description: "", location: "", start, end: start },
    ...{ isAllDay: false, isBusy: true, status: "confirmed", organizer: "a@example.com" },
    ...{ attendees: [], ownResponse: "accepted", etag: "1", link: "" },
    ...changes,
  };
}

describe("meeting triggers (ADR-115)", () => {
  it("counts only timed, busy, not declined meetings, once per start", () => {
    const starts = meetingStartsOf([
      event("2026-06-10T10:00:00Z"),
      event("2026-06-10T09:00:00Z"),
      event("2026-06-10T09:00:00Z"),
      event("2026-06-10T11:00:00Z", { ownResponse: "declined" }),
      event("2026-06-10T12:00:00Z", { isBusy: false }),
      event("2026-06-10T00:00:00Z", { isAllDay: true }),
      event("2026-06-10T13:00:00Z", { status: "cancelled" }),
      event("not a date"),
    ]);
    expect(starts.map((start) => start.toISOString())).toEqual([
      "2026-06-10T09:00:00.000Z",
      "2026-06-10T10:00:00.000Z",
    ]);
  });

  it("plans the lead time before each start inside the window", () => {
    const starts = [new Date("2026-06-10T08:10:00Z"), new Date("2026-06-10T09:00:00Z")];
    const from = new Date("2026-06-10T08:00:00Z");
    const to = new Date("2026-06-10T08:50:00Z");
    // 08:10 minus 15 minutes is before the window; 09:00 minus 15 is inside.
    expect(meetingInstants({ trigger, starts, from, to })).toEqual([
      new Date("2026-06-10T08:45:00Z"),
    ]);
    expect(meetingInstants({ trigger, starts: "unavailable", from, to })).toEqual([]);
  });

  it("matches a run to a meeting start exactly, and caps the estimate", () => {
    const at = new Date("2026-06-10T08:45:00Z");
    expect(meetingStillStarts({ trigger, starts: [new Date("2026-06-10T09:00:00Z")], at })).toBe(
      true,
    );
    expect(meetingStillStarts({ trigger, starts: [new Date("2026-06-10T09:05:00Z")], at })).toBe(
      false,
    );
    expect(meetingRunsPerMonth([at])).toBe(1);
    expect(meetingRunsPerMonth("unavailable")).toBe(720);
  });
});
