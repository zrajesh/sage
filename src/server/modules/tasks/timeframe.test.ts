import { describe, expect, it } from "vitest";
import { resolveTimeframe } from "./timeframe";

// 2026-11-30 is a Monday; 2026-12-05 a Saturday; 2026-12-06 a Sunday.
const MONDAY = "2026-11-30";
const dates = (scheduledOn: string | null, dueDate: string) => ({
  kind: "dates",
  scheduledOn,
  dueDate,
});
const unclear = (phrase: string) => ({ kind: "unclear", phrase });

describe("resolveTimeframe", () => {
  it("gives this weekend as Saturday to Sunday", () => {
    expect(resolveTimeframe("this weekend", MONDAY)).toEqual(dates("2026-12-05", "2026-12-06"));
    expect(resolveTimeframe("over the weekend", MONDAY)).toEqual(dates("2026-12-05", "2026-12-06"));
  });

  it("starts the weekend today when it is already Saturday or Sunday", () => {
    expect(resolveTimeframe("this weekend", "2026-12-05")).toEqual(
      dates("2026-12-05", "2026-12-06"),
    );
    expect(resolveTimeframe("this weekend", "2026-12-06")).toEqual(
      dates("2026-12-06", "2026-12-06"),
    );
  });

  it("gives next weekend as the weekend after this one", () => {
    expect(resolveTimeframe("next weekend", MONDAY)).toEqual(dates("2026-12-12", "2026-12-13"));
  });

  it("resolves today, tonight and tomorrow, with or without by", () => {
    expect(resolveTimeframe("today", MONDAY)).toEqual(dates(null, MONDAY));
    expect(resolveTimeframe("Tonight!", MONDAY)).toEqual(dates(null, MONDAY));
    expect(resolveTimeframe("by tomorrow", MONDAY)).toEqual(dates(null, "2026-12-01"));
  });

  it("gives this week as today to Sunday and next week as Monday to Sunday", () => {
    expect(resolveTimeframe("this week", MONDAY)).toEqual(dates(MONDAY, "2026-12-06"));
    expect(resolveTimeframe("this week", "2026-12-03")).toEqual(dates("2026-12-03", "2026-12-06"));
    expect(resolveTimeframe("next week", MONDAY)).toEqual(dates("2026-12-07", "2026-12-13"));
  });

  it("gives the last day of the month for this month and end of the month", () => {
    expect(resolveTimeframe("this month", MONDAY)).toEqual(dates(null, MONDAY));
    expect(resolveTimeframe("by the end of the month", "2026-02-03")).toEqual(
      dates(null, "2026-02-28"),
    );
    expect(resolveTimeframe("end of the month", "2028-02-03")).toEqual(dates(null, "2028-02-29"));
    expect(resolveTimeframe("end of this month", "2026-12-14")).toEqual(dates(null, "2026-12-31"));
  });

  it("resolves a weekday to its next occurrence, today included", () => {
    expect(resolveTimeframe("Friday", MONDAY)).toEqual(dates(null, "2026-12-04"));
    expect(resolveTimeframe("by friday", MONDAY)).toEqual(dates(null, "2026-12-04"));
    expect(resolveTimeframe("on Monday", MONDAY)).toEqual(dates(null, MONDAY));
    expect(resolveTimeframe("this sunday", MONDAY)).toEqual(dates(null, "2026-12-06"));
  });

  it("asks about next Friday, which people read two ways", () => {
    expect(resolveTimeframe("next Friday", MONDAY)).toEqual(unclear("next Friday"));
  });

  it("resolves calendar dates on or after today, rolling into next year", () => {
    expect(resolveTimeframe("on 14 December", MONDAY)).toEqual(dates(null, "2026-12-14"));
    expect(resolveTimeframe("December 14", MONDAY)).toEqual(dates(null, "2026-12-14"));
    expect(resolveTimeframe("by 3 March", MONDAY)).toEqual(dates(null, "2027-03-03"));
    expect(resolveTimeframe("2027-01-15", MONDAY)).toEqual(dates(null, "2027-01-15"));
  });

  it("calls impossible, past or unknown dates unclear", () => {
    expect(resolveTimeframe("31 April", MONDAY)).toEqual(unclear("31 April"));
    expect(resolveTimeframe("2026-02-30", MONDAY)).toEqual(unclear("2026-02-30"));
    expect(resolveTimeframe("2025-01-01", MONDAY)).toEqual(unclear("2025-01-01"));
    expect(resolveTimeframe("14 Smarch", MONDAY)).toEqual(unclear("14 Smarch"));
  });

  it("resolves in N days or weeks within ten years", () => {
    expect(resolveTimeframe("in 3 days", MONDAY)).toEqual(dates(null, "2026-12-03"));
    expect(resolveTimeframe("in 1 week", MONDAY)).toEqual(dates(null, "2026-12-07"));
    expect(resolveTimeframe("in 0 days", MONDAY)).toEqual(unclear("in 0 days"));
    expect(resolveTimeframe("in 9999 days", MONDAY)).toEqual(unclear("in 9999 days"));
  });

  it("never guesses a vague phrase and ignores an empty one", () => {
    for (const phrase of ["soon", "later", "ASAP", "end of the sprint", "sometime next year"]) {
      expect(resolveTimeframe(phrase, MONDAY)).toEqual(unclear(phrase));
    }
    expect(resolveTimeframe("  ", MONDAY)).toBeUndefined();
  });
});
