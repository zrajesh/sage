import { describe, expect, it } from "vitest";
import { arrivalText, pendingArrivalText } from "./briefing-arrival";

const at = (iso: string) => new Date(iso);
const base = { locale: "en-GB", timeZone: "Europe/Berlin" } as const;

describe("arrivalText", () => {
  it("says today, tomorrow or the weekday in the viewer's time zone", () => {
    const now = at("2026-12-07T20:00:00Z"); // 21:00 Monday in Berlin
    expect(arrivalText({ ...base, kind: "daily", now, next: at("2026-12-07T22:30:00Z") })).toBe(
      "Your first briefing arrives today at 23:30.",
    );
    expect(arrivalText({ ...base, kind: "daily", now, next: at("2026-12-08T06:30:00Z") })).toBe(
      "Your first briefing arrives tomorrow at 07:30.",
    );
    // 00:30 Wednesday in Berlin is the day after tomorrow there, though still Tuesday in UTC.
    expect(arrivalText({ ...base, kind: "weekly", now, next: at("2026-12-08T23:30:00Z") })).toBe(
      "Your first weekly review arrives on Wednesday at 00:30.",
    );
  });
});

describe("pendingArrivalText", () => {
  it("names the briefing kind without a time", () => {
    expect(pendingArrivalText("daily")).toBe("Your first briefing arrives soon.");
    expect(pendingArrivalText("weekly")).toBe("Your first weekly review arrives soon.");
  });
});
