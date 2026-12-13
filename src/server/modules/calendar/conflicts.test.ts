import { describe, expect, it } from "vitest";
import type { CalendarEvent } from "@/server/platform/calendar/types";
import { findConflicts, upcomingMeetings } from "./conflicts";

const DAY = "2026-03-10";

function event(id: string, [from, to]: [string, string], extra: Partial<CalendarEvent> = {}) {
  const base: CalendarEvent = {
    id,
    link: "",
    title: id,
    description: "",
    location: "",
    start: `${DAY}T${from}:00.000Z`,
    end: `${DAY}T${to}:00.000Z`,
    isAllDay: false,
    isBusy: true,
    status: "confirmed",
    organizer: "owner@example.test",
    attendees: [],
    ownResponse: "accepted",
    etag: `${id}-v1`,
  };
  return { ...base, ...extra };
}

const pairs = (events: CalendarEvent[]) =>
  findConflicts(events).map(({ first, second, overlapMinutes }) => [
    first.id,
    second.id,
    overlapMinutes,
  ]);

describe("findConflicts", () => {
  it("finds overlapping events with the overlap in minutes", () => {
    const events = [event("b", ["14:30", "15:30"]), event("a", ["14:00", "15:00"])];
    expect(pairs(events)).toEqual([["a", "b", 30]]);
  });

  it("finds every pair when one event overlaps several", () => {
    const events = [
      event("long", ["09:00", "12:00"]),
      event("x", ["09:30", "10:00"]),
      event("y", ["11:00", "11:30"]),
    ];
    expect(pairs(events)).toEqual([
      ["long", "x", 30],
      ["long", "y", 30],
    ]);
  });

  it("does not count back-to-back events", () => {
    expect(pairs([event("a", ["09:00", "10:00"]), event("b", ["10:00", "11:00"])])).toEqual([]);
  });

  it("ignores cancelled, free, all-day and declined events", () => {
    const events = [
      event("a", ["09:00", "10:00"]),
      event("cancelled", ["09:00", "10:00"], { status: "cancelled" }),
      event("free", ["09:00", "10:00"], { isBusy: false }),
      event("allday", ["00:00", "23:59"], { isAllDay: true }),
      event("declined", ["09:00", "10:00"], { ownResponse: "declined" }),
    ];
    expect(pairs(events)).toEqual([]);
  });

  it("counts tentative events and unanswered invitations", () => {
    const events = [
      event("a", ["09:00", "10:00"], { status: "tentative" }),
      event("b", ["09:30", "10:30"], { ownResponse: "needs_action" }),
    ];
    expect(pairs(events)).toEqual([["a", "b", 30]]);
  });
});

describe("upcomingMeetings", () => {
  it("lists meetings starting within the window, not ones already started or declined", () => {
    const now = new Date(`${DAY}T08:50:00.000Z`);
    const events = [
      event("started", ["08:30", "09:30"]),
      event("soon", ["09:00", "09:30"]),
      event("declined", ["09:05", "09:30"], { ownResponse: "declined" }),
      event("later", ["10:00", "11:00"]),
    ];
    const ids = upcomingMeetings(events, { now, minutes: 15 }).map(({ id }) => id);
    expect(ids).toEqual(["soon"]);
  });
});
