import { describe, expect, it } from "vitest";
import { describeSchedule, scheduleSchema, type Schedule } from "@/contracts/automations";
import { isTimeZone, nextOccurrences, occurrencesBetween, weeklySlotAt } from "./schedule";

const at = (iso: string) => new Date(iso);
const iso = (dates: Date[]) => dates.map((date) => date.toISOString());
const daily = (time: string): Schedule => ({ frequency: "daily", time });

describe("occurrencesBetween", () => {
  it("runs once a day at the owner's wall time", () => {
    const runs = occurrencesBetween(daily("08:00"), {
      timeZone: "Asia/Kolkata",
      from: at("2026-06-01T00:00:00Z"),
      to: at("2026-06-04T00:00:00Z"),
    });
    // 08:00 in India is 02:30 UTC.
    expect(iso(runs)).toEqual([
      "2026-06-01T02:30:00.000Z",
      "2026-06-02T02:30:00.000Z",
      "2026-06-03T02:30:00.000Z",
    ]);
  });

  it("keeps the wall time across a spring-forward change", () => {
    const runs = occurrencesBetween(daily("08:00"), {
      timeZone: "Europe/London",
      from: at("2026-03-28T00:00:00Z"),
      to: at("2026-03-31T00:00:00Z"),
    });
    expect(iso(runs)).toEqual([
      "2026-03-28T08:00:00.000Z",
      "2026-03-29T07:00:00.000Z",
      "2026-03-30T07:00:00.000Z",
    ]);
  });

  it("runs a time skipped by the change the same amount later, once", () => {
    // London skips 01:00 to 02:00 on 29 March 2026: 01:30 runs at 02:30 summer time.
    const runs = occurrencesBetween(daily("01:30"), {
      timeZone: "Europe/London",
      from: at("2026-03-29T00:00:00Z"),
      to: at("2026-03-30T00:00:00Z"),
    });
    expect(iso(runs)).toEqual(["2026-03-29T01:30:00.000Z"]);
  });

  it("runs a time that happens twice in a fall-back change once, at the first", () => {
    // New York repeats 01:00 to 02:00 on 1 November 2026.
    const runs = occurrencesBetween(daily("01:30"), {
      timeZone: "America/New_York",
      from: at("2026-11-01T00:00:00Z"),
      to: at("2026-11-02T00:00:00Z"),
    });
    expect(iso(runs)).toEqual(["2026-11-01T05:30:00.000Z"]);
  });

  it("has exactly one run per local day over a whole year with two changes", () => {
    for (const timeZone of ["America/New_York", "Europe/Berlin", "Australia/Sydney", "UTC"]) {
      const runs = occurrencesBetween(daily("02:30"), {
        timeZone,
        from: at("2026-01-01T12:00:00Z"),
        to: at("2027-01-01T12:00:00Z"),
      });
      const days = runs.map((run) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(run));
      expect(new Set(days).size).toBe(runs.length);
      expect(runs.length).toBe(365);
    }
  });
});

describe("occurrencesBetween: days and edges", () => {
  it("uses the owner's calendar day for weekdays, not the UTC day", () => {
    // Monday 07:00 in Auckland is Sunday evening in UTC.
    const runs = occurrencesBetween(
      { frequency: "weekdays", time: "07:00" },
      {
        timeZone: "Pacific/Auckland",
        from: at("2026-06-05T00:00:00Z"),
        to: at("2026-06-09T00:00:00Z"),
      },
    );
    expect(iso(runs)).toEqual(["2026-06-07T19:00:00.000Z", "2026-06-08T19:00:00.000Z"]);
  });

  it("runs a weekly schedule on the chosen days only", () => {
    const runs = occurrencesBetween(
      { frequency: "weekly", time: "18:15", days: [1, 4] },
      { timeZone: "UTC", from: at("2026-06-01T00:00:00Z"), to: at("2026-06-15T00:00:00Z") },
    );
    expect(iso(runs)).toEqual([
      "2026-06-01T18:15:00.000Z",
      "2026-06-04T18:15:00.000Z",
      "2026-06-08T18:15:00.000Z",
      "2026-06-11T18:15:00.000Z",
    ]);
  });

  it("includes a run exactly at the start and excludes one exactly at the end", () => {
    const window = { timeZone: "UTC", from: at("2026-06-01T08:00:00Z") };
    expect(
      iso(occurrencesBetween(daily("08:00"), { ...window, to: at("2026-06-02T08:00:00Z") })),
    ).toEqual(["2026-06-01T08:00:00.000Z"]);
  });

  it("handles a zone with a 45-minute offset", () => {
    const runs = occurrencesBetween(daily("09:00"), {
      timeZone: "Asia/Kathmandu",
      from: at("2026-06-01T00:00:00Z"),
      to: at("2026-06-02T00:00:00Z"),
    });
    expect(iso(runs)).toEqual(["2026-06-01T03:15:00.000Z"]);
  });

  it("returns nothing for an empty window and refuses a window over 400 days", () => {
    const from = at("2026-06-01T00:00:00Z");
    expect(occurrencesBetween(daily("08:00"), { timeZone: "UTC", from, to: from })).toEqual([]);
    expect(() =>
      occurrencesBetween(daily("08:00"), {
        timeZone: "UTC",
        from,
        to: at("2027-07-10T00:00:00Z"),
      }),
    ).toThrow(RangeError);
  });
});

describe("nextOccurrences", () => {
  it("gives the next three runs strictly after now", () => {
    const runs = nextOccurrences(
      { frequency: "weekly", time: "08:00", days: [1] },
      { timeZone: "Europe/London", after: at("2026-06-01T07:00:00Z"), count: 3 },
    );
    // 08:00 British summer time is 07:00 UTC: the run at that instant is not "next".
    expect(iso(runs)).toEqual([
      "2026-06-08T07:00:00.000Z",
      "2026-06-15T07:00:00.000Z",
      "2026-06-22T07:00:00.000Z",
    ]);
  });
});

describe("describeSchedule", () => {
  it("reads like the editor preview", () => {
    expect(describeSchedule({ frequency: "weekdays", time: "08:00" })).toBe(
      "Every weekday at 08:00, your time zone",
    );
    expect(describeSchedule(daily("21:30"))).toBe("Every day at 21:30, your time zone");
    expect(describeSchedule({ frequency: "weekly", time: "09:00", days: [0, 4, 1] })).toBe(
      "Every Monday, Thursday and Sunday at 09:00, your time zone",
    );
    expect(describeSchedule({ frequency: "weekly", time: "09:00", days: [3] })).toBe(
      "Every Wednesday at 09:00, your time zone",
    );
    expect(
      describeSchedule({ frequency: "weekly", time: "09:00", days: [0, 1, 2, 3, 4, 5, 6] }),
    ).toBe("Every day at 09:00, your time zone");
  });
});

describe("schedule input", () => {
  it("accepts valid schedules and refuses bad times, days and zones", () => {
    expect(scheduleSchema.safeParse({ frequency: "daily", time: "23:59" }).success).toBe(true);
    expect(scheduleSchema.safeParse({ frequency: "daily", time: "24:00" }).success).toBe(false);
    expect(scheduleSchema.safeParse({ frequency: "daily", time: "8:00" }).success).toBe(false);
    expect(scheduleSchema.safeParse({ frequency: "weekly", time: "08:00", days: [] }).success).toBe(
      false,
    );
    expect(
      scheduleSchema.safeParse({ frequency: "weekly", time: "08:00", days: [7] }).success,
    ).toBe(false);
    expect(isTimeZone("Europe/London")).toBe(true);
    expect(isTimeZone("Mars/Olympus_Mons")).toBe(false);
  });
});

describe("weeklySlotAt", () => {
  it("reads the weekday and minute on the owner's wall clock", () => {
    // Sunday 2026-12-06 22:45 UTC is Monday 04:15 in Kolkata and Sunday 14:45 in Los Angeles.
    const instant = new Date("2026-12-06T22:45:30Z");
    expect(weeklySlotAt(instant, "UTC")).toEqual({ day: 0, time: "22:45" });
    expect(weeklySlotAt(instant, "Asia/Kolkata")).toEqual({ day: 1, time: "04:15" });
    expect(weeklySlotAt(instant, "America/Los_Angeles")).toEqual({ day: 0, time: "14:45" });
  });
});
