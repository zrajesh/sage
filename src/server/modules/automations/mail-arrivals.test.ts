import { describe, expect, it } from "vitest";
import { isMailTrigger, MAIL_RUNS_CAP, mailRunsPerMonth, newArrivals } from "./mail-arrivals";

const at = (iso: string) => new Date(iso);

describe("important mail triggers", () => {
  it("recognises only the important mail event", () => {
    expect(isMailTrigger({ type: "event", event: "important_mail" })).toBe(true);
    expect(isMailTrigger({ type: "event", event: "github_activity" })).toBe(false);
    expect(isMailTrigger({ type: "condition", condition: "task_overdue" })).toBe(false);
  });

  it("keeps arrivals at or after the automation was switched on", () => {
    const since = at("2026-06-10T08:00:00Z");
    const arrivals = [at("2026-06-10T07:59:59Z"), since, at("2026-06-10T09:00:00Z")];
    expect(newArrivals(arrivals, since)).toEqual([since, at("2026-06-10T09:00:00Z")]);
  });

  it("estimates distinct hours scaled from 14 to 30 days, capped at one an hour", () => {
    expect(mailRunsPerMonth([])).toBe(0);
    expect(mailRunsPerMonth([at("2026-06-01T09:05:00Z"), at("2026-06-01T09:55:00Z")])).toBe(3);
    const everyHour = Array.from({ length: 400 }, (_, hour) => new Date(hour * 3_600_000));
    expect(mailRunsPerMonth(everyHour)).toBe(MAIL_RUNS_CAP);
    expect(mailRunsPerMonth("unavailable")).toBe(MAIL_RUNS_CAP);
  });
});
