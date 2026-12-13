import { describe, expect, it } from "vitest";
import { endOfLocalDay, localDateAt } from "./schedule";

describe("local days for deadlines (ADR-114)", () => {
  it("reads the local date in the owner's time zone", () => {
    const instant = new Date("2026-03-01T23:30:00Z");
    expect(localDateAt(instant, "UTC")).toBe("2026-03-01");
    expect(localDateAt(instant, "Asia/Kolkata")).toBe("2026-03-02");
    expect(localDateAt(instant, "America/New_York")).toBe("2026-03-01");
  });

  it("ends a day at the next local midnight, across daylight-saving changes", () => {
    expect(endOfLocalDay("2026-03-01", "UTC").toISOString()).toBe("2026-03-02T00:00:00.000Z");
    expect(endOfLocalDay("2026-03-01", "Asia/Kolkata").toISOString()).toBe(
      "2026-03-01T18:30:00.000Z",
    );
    // New York moves to summer time on 2026-03-08; the day after ends at UTC-4.
    expect(endOfLocalDay("2026-03-07", "America/New_York").toISOString()).toBe(
      "2026-03-08T05:00:00.000Z",
    );
    expect(endOfLocalDay("2026-03-08", "America/New_York").toISOString()).toBe(
      "2026-03-09T04:00:00.000Z",
    );
  });
});
