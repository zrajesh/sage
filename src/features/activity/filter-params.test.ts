import { describe, expect, it } from "vitest";
import { NO_RUN_FILTERS } from "./api";
import { filterParams } from "./run-list-api";

describe("activity filter parameters", () => {
  it("sends nothing when no filter is set", () => {
    expect(filterParams(NO_RUN_FILTERS, "UTC")).toEqual([]);
  });

  it("turns a one-day range into the whole day in the owner's time zone", () => {
    const params = new Map(
      filterParams({ ...NO_RUN_FILTERS, from: "2026-03-10", to: "2026-03-10" }, "Asia/Kolkata"),
    );
    expect(params.get("after")).toBe("2026-03-09T18:30:00.000Z");
    expect(params.get("before")).toBe("2026-03-10T18:30:00.000Z");
  });

  it("passes status and source and ignores a malformed date", () => {
    expect(
      filterParams({ status: "failed", source: "chat", from: "10/03/2026", to: "" }, "UTC"),
    ).toEqual([
      ["status", "failed"],
      ["source", "chat"],
    ]);
  });
});
