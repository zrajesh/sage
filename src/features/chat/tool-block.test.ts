import { describe, expect, it } from "vitest";
import { toolBlockPill } from "./tool-block";

const approval = (state: "pending" | "approved" | "rejected" | "expired") => ({
  id: "0190a000-0000-7000-8000-00000000a001",
  state,
  risk: "medium" as const,
  input: "{}",
  expiresAt: "2026-12-13T12:00:00.000Z",
  untrustedSources: [],
});

describe("toolBlockPill", () => {
  it("keeps Waiting for approval while the decision is pending", () => {
    expect(toolBlockPill({ status: "needs_approval", approval: approval("pending") })).toBe(
      "waiting_approval",
    );
  });

  it.each(["approved", "rejected", "expired"] as const)(
    "shows the %s decision instead of waiting",
    (state) => {
      expect(toolBlockPill({ status: "needs_approval", approval: approval(state) })).toBe(state);
    },
  );

  it("shows the call's own status when it needed no approval", () => {
    expect(toolBlockPill({ status: "succeeded", approval: null })).toBe("completed");
    expect(toolBlockPill({ status: "failed", approval: null })).toBe("failed");
  });
});
