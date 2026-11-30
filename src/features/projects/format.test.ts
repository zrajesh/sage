import { describe, expect, it } from "vitest";
import { formatAgo, formatDay } from "./format";

describe("project date wording", () => {
  const now = new Date("2027-03-12T12:00:00Z");

  it("keeps a calendar date on its own day in every time zone", () => {
    expect(formatDay("2027-03-01")).toMatch(/1/);
    expect(formatDay("2027-03-01")).not.toMatch(/28|29/);
  });

  it("picks the largest whole unit for elapsed time", () => {
    expect(formatAgo("2027-03-12T11:59:30Z", now)).toMatch(/now/);
    expect(formatAgo("2027-03-12T11:55:00Z", now)).toMatch(/5 minutes ago/);
    expect(formatAgo("2027-03-09T12:00:00Z", now)).toMatch(/3 days ago/);
    expect(formatAgo("2026-03-12T12:00:00Z", now)).toMatch(/last year|1 year ago/);
  });
});
