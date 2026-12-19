import { afterEach, describe, expect, it, vi } from "vitest";
import { areErrorToastsMuted } from "@/components/ui/toast-mute";
import { reauthUrlFor } from "@/contracts/reauth";
import { apiFetch, isReauthBody, REAUTH_EVENT } from "./api-fetch";

const reauthReply = () =>
  Response.json(
    { error: { code: "reauth_required", message: "Sign in again.", requestId: "r", details: {} } },
    { status: 403 },
  );

/** A window stand-in that records the events apiFetch raises and the pages it opens. */
function stubWindow() {
  const target = new EventTarget();
  const seen: string[] = [];
  target.addEventListener(REAUTH_EVENT, () => seen.push(REAUTH_EVENT));
  const assign = vi.fn();
  vi.stubGlobal("window", Object.assign(target, { location: { assign } }));
  return { seen, assign };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("apiFetch and the recent sign-in rule (ADR-137)", () => {
  it("raises the reauth event for a 403 reauth_required and leaves the body readable", async () => {
    const { seen } = stubWindow();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(reauthReply())),
    );
    const response = await apiFetch("/api/v1/settings/browser", { method: "PUT" });
    expect(seen).toEqual([REAUTH_EVENT]);
    // The caller's "Could not save" would repeat the dialog, so error toasts pause briefly.
    expect(areErrorToastsMuted()).toBe(true);
    expect(isReauthBody(await response.json())).toBe(true);
  });

  it("stays quiet for other 403s and when the caller shows its own notice", async () => {
    const { seen } = stubWindow();
    const forbidden = Response.json({ error: { code: "forbidden" } }, { status: 403 });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(forbidden).mockResolvedValueOnce(reauthReply()),
    );
    await apiFetch("/a");
    await apiFetch("/b", undefined, { reauthPrompt: false });
    expect(seen).toEqual([]);
  });

  it("still sends an ended session to sign-in", async () => {
    const { assign } = stubWindow();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(null, { status: 401 }))),
    );
    await apiFetch("/a");
    expect(assign).toHaveBeenCalledWith("/sign-in");
  });

  it("reads only well-formed reauth bodies", () => {
    expect(isReauthBody(null)).toBe(false);
    expect(isReauthBody({ error: "reauth_required" })).toBe(false);
    expect(isReauthBody({ error: { code: "reauth_required" } })).toBe(true);
  });
});

describe("reauthUrlFor", () => {
  it("comes back to allowlisted screens only", () => {
    expect(reauthUrlFor("/settings")).toBe("/api/v1/auth/github/start?return=settings");
    expect(reauthUrlFor("/integrations")).toBe("/api/v1/auth/github/start?return=integrations");
    expect(reauthUrlFor("/chat/123")).toBe("/api/v1/auth/github/start");
    expect(reauthUrlFor("//evil.example")).toBe("/api/v1/auth/github/start");
  });
});
