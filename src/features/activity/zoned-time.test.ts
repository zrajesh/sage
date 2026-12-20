import { describe, expect, it } from "vitest";
import { usableTimeZone, zonedDayStart, zonedParts } from "./zoned-time";

describe("days and times in the owner's time zone", () => {
  it("puts an instant on the owner's calendar day, not UTC's", () => {
    const instant = new Date("2027-03-12T23:30:00Z");
    expect(zonedParts(instant, "UTC")).toEqual({ day: "2027-03-12", time: "23:30" });
    expect(zonedParts(instant, "Asia/Kolkata")).toEqual({ day: "2027-03-13", time: "05:00" });
    expect(zonedParts(instant, "America/Los_Angeles")).toEqual({
      day: "2027-03-12",
      time: "15:30",
    });
  });

  it("writes midnight as 00:00", () => {
    expect(zonedParts(new Date("2027-01-01T00:00:00Z"), "UTC").time).toBe("00:00");
  });

  it("starts a day at the zone's midnight, across clock changes", () => {
    expect(zonedDayStart("2027-03-12", 0, "UTC")).toBe("2027-03-12T00:00:00.000Z");
    expect(zonedDayStart("2027-03-12", 1, "Pacific/Kiritimati")).toBe("2027-03-12T10:00:00.000Z");
    // Clocks in Los Angeles go forward on 2027-03-14 at 02:00: that day is 23 hours long.
    expect(zonedDayStart("2027-03-14", 0, "America/Los_Angeles")).toBe("2027-03-14T08:00:00.000Z");
    expect(zonedDayStart("2027-03-14", 1, "America/Los_Angeles")).toBe("2027-03-15T07:00:00.000Z");
    expect(zonedDayStart("2027-11-07", 1, "America/Los_Angeles")).toBe("2027-11-08T08:00:00.000Z");
  });

  it("rejects text that is not a calendar day and zones the runtime does not know", () => {
    expect(zonedDayStart("12/03/2027", 0, "UTC")).toBeNull();
    expect(usableTimeZone("Europe/Berlin")).toBe(true);
    expect(usableTimeZone("Not/AZone")).toBe(false);
  });
});
