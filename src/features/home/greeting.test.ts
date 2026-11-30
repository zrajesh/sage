import { describe, expect, it } from "vitest";
import { greetingFor, headingDate } from "./greeting";

describe("greetingFor", () => {
  it.each([
    [0, "Good evening, Ada"],
    [4, "Good evening, Ada"],
    [5, "Good morning, Ada"],
    [11, "Good morning, Ada"],
    [12, "Good afternoon, Ada"],
    [17, "Good afternoon, Ada"],
    [18, "Good evening, Ada"],
    [23, "Good evening, Ada"],
  ])("greets at %i:00 as %s", (hour, expected) => {
    expect(greetingFor({ name: "Ada", hour })).toBe(expected);
  });

  it("leaves the name out when the profile has none", () => {
    expect(greetingFor({ name: "  ", hour: 9 })).toBe("Good morning");
  });
});

describe("headingDate", () => {
  it("shows the owner's own date, whatever the browser's time zone", () => {
    expect(headingDate("2026-11-30")).toBe("Mon 30 Nov 2026");
    expect(headingDate("2027-01-01")).toBe("Fri 1 Jan 2027");
  });
});
