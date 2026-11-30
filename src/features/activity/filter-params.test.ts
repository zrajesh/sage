import { describe, expect, it } from "vitest";
import { NO_RUN_FILTERS, filterParams } from "./api";

describe("activity filter parameters", () => {
  it("sends nothing when no filter is set", () => {
    expect(filterParams(NO_RUN_FILTERS)).toEqual([]);
  });

  it("turns a one-day range into the whole local day", () => {
    const params = new Map(
      filterParams({ ...NO_RUN_FILTERS, from: "2026-03-10", to: "2026-03-10" }),
    );
    const after = new Date(params.get("after") ?? "");
    const before = new Date(params.get("before") ?? "");
    expect(after.getDate()).toBe(10);
    expect(after.getHours()).toBe(0);
    expect(before.getTime() - after.getTime()).toBe(24 * 60 * 60 * 1000);
  });

  it("passes status and source and ignores a malformed date", () => {
    expect(filterParams({ status: "failed", source: "chat", from: "10/03/2026", to: "" })).toEqual([
      ["status", "failed"],
      ["source", "chat"],
    ]);
  });
});
