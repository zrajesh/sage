import { describe, expect, it, vi } from "vitest";
import { decisionToast } from "./use-decision";

const retry = vi.fn();

describe("decisionToast", () => {
  it("names the recorded decision", () => {
    expect(decisionToast("recorded", "approved", retry)).toEqual({
      tone: "success",
      title: "Approved",
    });
    expect(decisionToast("recorded", "rejected", retry)).toEqual({
      tone: "success",
      title: "Rejected",
    });
  });
  it("says a request is gone only when the server has none", () => {
    expect(decisionToast("gone", "approved", retry).title).toBe(
      "That request is no longer available",
    );
  });
  it("asks to try again when the decision never reached the server", () => {
    const { tone, title, action } = decisionToast("failed", "approved", retry);
    expect(tone).toBe("danger");
    expect(action?.label).toBe("Try again");
    action?.run();
    expect(retry).toHaveBeenCalledOnce();
    expect(title).toBe("Sage could not record your decision.");
    expect(title).not.toContain("no longer available");
  });
});
