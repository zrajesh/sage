import { describe, expect, it } from "vitest";
import { bytesText, countText, durationText, evalRunText, percentText } from "./format";

describe("percentText", () => {
  it("never rounds a near miss up to 100% or a small share down to 0%", () => {
    expect(percentText(1)).toBe("100%");
    expect(percentText(0.996)).toBe("99%");
    expect(percentText(0.004)).toBe("<1%");
    expect(percentText(0)).toBe("0%");
    expect(percentText(2 / 3)).toBe("67%");
  });
});

describe("durationText", () => {
  it("shows milliseconds under a second and seconds above", () => {
    expect(durationText(850.4)).toBe("850 ms");
    expect(durationText(2400)).toBe("2.4 s");
    expect(durationText(999.6)).toBe("1.0 s");
  });
});

describe("evalRunText", () => {
  const run = {
    kind: "smoke",
    startedAt: "2026-12-07T09:00:00.000Z",
    finishedAt: "2026-12-07T09:10:00.000Z",
    caseCount: 20,
  } as const;
  const format = (iso: string) => iso.slice(11, 16);
  it("says how the latest run went", () => {
    expect(evalRunText({ ...run, status: "completed" }, format)).toBe(
      "Smoke evaluation, 20 cases · finished 09:10",
    );
    expect(evalRunText({ ...run, status: "running", finishedAt: null, caseCount: 1 }, format)).toBe(
      "Smoke evaluation, 1 case so far · started 09:00",
    );
    expect(evalRunText({ ...run, status: "failed" }, format)).toBe(
      "Smoke evaluation, 20 cases · stopped early 09:10; its scores are not used",
    );
  });
});

describe("countText", () => {
  it("keeps small counts whole and shortens large ones", () => {
    expect(countText(950)).toBe("950");
    expect(countText(12_340)).toBe("12.3K");
    expect(countText(1_200_000)).toBe("1.2M");
  });
});

describe("bytesText", () => {
  it("uses binary units with one decimal below 100", () => {
    expect(bytesText(512)).toBe("512 B");
    expect(bytesText(3.45 * 1024 ** 2)).toBe("3.5 MB");
    expect(bytesText(250 * 1024 ** 2)).toBe("250 MB");
    expect(bytesText(1024 ** 3)).toBe("1 GB");
  });
});
