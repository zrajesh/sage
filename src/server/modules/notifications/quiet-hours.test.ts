import { describe, expect, it } from "vitest";
import { localDayStart, quietUntil } from "./quiet-hours";

const overnight = { isEnabled: true, start: "22:00", end: "07:00" };
const at = (iso: string) => new Date(iso);

describe("quietUntil", () => {
  it("is quiet late in the evening and ends at the next morning's end time", () => {
    const until = quietUntil(overnight, { timeZone: "UTC", now: at("2026-03-02T23:30:00Z") });
    expect(until?.toISOString()).toBe("2026-03-03T07:00:00.000Z");
  });

  it("is quiet early in the morning before the end time", () => {
    const until = quietUntil(overnight, { timeZone: "UTC", now: at("2026-03-03T06:59:00Z") });
    expect(until?.toISOString()).toBe("2026-03-03T07:00:00.000Z");
  });

  it("is not quiet during the day, nor at the end time itself", () => {
    expect(quietUntil(overnight, { timeZone: "UTC", now: at("2026-03-03T12:00:00Z") })).toBeNull();
    expect(quietUntil(overnight, { timeZone: "UTC", now: at("2026-03-03T07:00:00Z") })).toBeNull();
  });

  it("starts exactly at the start time", () => {
    const until = quietUntil(overnight, { timeZone: "UTC", now: at("2026-03-03T22:00:00Z") });
    expect(until?.toISOString()).toBe("2026-03-04T07:00:00.000Z");
  });

  it("handles a daytime window that does not wrap", () => {
    const lunch = { isEnabled: true, start: "12:00", end: "13:00" };
    const until = quietUntil(lunch, { timeZone: "UTC", now: at("2026-03-03T12:30:00Z") });
    expect(until?.toISOString()).toBe("2026-03-03T13:00:00.000Z");
    expect(quietUntil(lunch, { timeZone: "UTC", now: at("2026-03-03T13:30:00Z") })).toBeNull();
  });

  it("reads the wall clock in the owner's time zone", () => {
    // 04:30 UTC is 23:30 the evening before in New York (UTC-5 in winter).
    const until = quietUntil(overnight, {
      timeZone: "America/New_York",
      now: at("2026-01-15T04:30:00Z"),
    });
    expect(until?.toISOString()).toBe("2026-01-15T12:00:00.000Z");
  });

  it("ends at local 07:00 on the morning after a spring-forward change", () => {
    // Clocks in New York go forward on 8 March 2026; 07:00 local is then 11:00 UTC.
    const until = quietUntil(overnight, {
      timeZone: "America/New_York",
      now: at("2026-03-08T04:00:00Z"),
    });
    expect(until?.toISOString()).toBe("2026-03-08T11:00:00.000Z");
  });

  it("is never quiet when turned off or when start equals end", () => {
    const now = at("2026-03-02T23:30:00Z");
    expect(quietUntil({ ...overnight, isEnabled: false }, { timeZone: "UTC", now })).toBeNull();
    const empty = { isEnabled: true, start: "22:00", end: "22:00" };
    expect(quietUntil(empty, { timeZone: "UTC", now })).toBeNull();
  });
});

describe("localDayStart", () => {
  it("is local midnight in the owner's time zone", () => {
    const start = localDayStart({ timeZone: "Asia/Kolkata", now: at("2026-03-03T20:00:00Z") });
    // 20:00 UTC is 01:30 on 4 March in India (UTC+5:30); that day began at 18:30 UTC.
    expect(start.toISOString()).toBe("2026-03-03T18:30:00.000Z");
  });

  it("is the same instant just after midnight", () => {
    const start = localDayStart({ timeZone: "UTC", now: at("2026-03-03T00:00:00Z") });
    expect(start.toISOString()).toBe("2026-03-03T00:00:00.000Z");
  });
});
