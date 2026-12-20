import { describe, expect, it } from "vitest";
import { backupsToKeep } from "./retention";

/** `count` consecutive UTC days ending on `last`, newest last. */
function daysEnding(last: string, count: number): string[] {
  const end = new Date(`${last}T00:00:00Z`).getTime();
  return Array.from({ length: count }, (_, index) =>
    new Date(end - (count - 1 - index) * 86_400_000).toISOString().slice(0, 10),
  );
}

describe("backupsToKeep", () => {
  it("keeps everything while there are seven or fewer", () => {
    const days = daysEnding("2026-12-20", 7);
    expect([...backupsToKeep(days)].sort()).toEqual(days);
  });

  it("keeps the newest seven days and the newest backup of each of the four newest weeks", () => {
    // 2026-12-20 is a Sunday; weeks start on Monday (12-14, 12-07, 11-30, 11-23).
    const kept = [...backupsToKeep(daysEnding("2026-12-20", 60))].sort();
    expect(kept).toEqual([
      "2026-11-29",
      "2026-12-06",
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
  });

  it("counts weeks that have a backup, so gaps keep older weekly copies", () => {
    const days = ["2026-09-01", "2026-10-01", ...daysEnding("2026-12-20", 8)];
    const kept = [...backupsToKeep(days)].sort();
    expect(kept).toEqual(["2026-09-01", "2026-10-01", ...daysEnding("2026-12-20", 8)]);
    expect(backupsToKeep(["2026-08-01", ...days]).has("2026-08-01")).toBe(false);
  });

  it("drops the oldest once more than seven days and four weeks are present", () => {
    const days = ["2026-08-01", ...daysEnding("2026-12-20", 30)];
    expect(backupsToKeep(days).has("2026-08-01")).toBe(false);
    expect(backupsToKeep(days).has("2026-11-21")).toBe(false);
  });
});
