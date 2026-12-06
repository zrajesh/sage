import { describe, expect, it } from "vitest";
import { viewForKind } from "./use-briefing";

const daily = { briefing: null, nextScheduledAt: null, forKind: "daily" as const };
const failure = { kind: "failed" as const, requestId: "req-1", status: 500 };

describe("viewForKind (F4)", () => {
  it("keeps a loaded briefing of the chosen kind, refreshing or not", () => {
    const view = { kind: "loaded" as const, value: daily, isRefreshing: true, failure: null };
    expect(viewForKind(view, "daily")).toBe(view);
  });

  it("shows loading, not the daily briefing, while the weekly review loads", () => {
    const view = { kind: "loaded" as const, value: daily, isRefreshing: true, failure: null };
    expect(viewForKind(view, "weekly")).toEqual({ kind: "loading" });
  });

  it("shows the failure, not the daily briefing, when the weekly review fails to load", () => {
    const view = { kind: "loaded" as const, value: daily, isRefreshing: false, failure };
    expect(viewForKind(view, "weekly")).toEqual({ kind: "failed", failure });
  });
});
