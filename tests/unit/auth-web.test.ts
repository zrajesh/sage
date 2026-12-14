import { describe, expect, it } from "vitest";
import {
  OAUTH_STATE_TTL_MS,
  createOAuthState,
  pkceVerifierFor,
  verifyOAuthState,
} from "@/server/modules/access/oauth-state";
import {
  clearCookie,
  cookieName,
  readCookie,
  serializeCookie,
} from "@/server/platform/http/cookies";
import { assertSameOrigin } from "@/server/platform/http/origin";

const secret = "s".repeat(40);
const now = new Date("2026-03-10T08:00:00Z");
const app = "https://sage.example";

describe("origin check", () => {
  const post = (headers: Record<string, string>) =>
    new Request("https://sage.example/api/v1/x", { method: "POST", headers });
  it("lets safe methods through", () => {
    expect(() => {
      assertSameOrigin(new Request(app), app);
    }).not.toThrow();
  });
  it("accepts a matching Origin or Referer", () => {
    expect(() => {
      assertSameOrigin(post({ origin: app }), app);
    }).not.toThrow();
    expect(() => {
      assertSameOrigin(post({ referer: `${app}/page` }), app);
    }).not.toThrow();
  });
  it("rejects a foreign, malformed or missing origin", () => {
    for (const headers of [{ origin: "https://evil.example" }, { origin: "nonsense" }, {}]) {
      expect(() => {
        assertSameOrigin(post(headers), app);
      }).toThrow(expect.objectContaining({ status: 403 }));
    }
  });
});

describe("cookies", () => {
  it("reads one cookie among several", () => {
    const request = new Request(app, { headers: { cookie: "a=1; sage_session=tok; b=2" } });
    expect(readCookie(request, "sage_session")).toBe("tok");
    expect(readCookie(request, "missing")).toBeUndefined();
  });
  it("sets httpOnly, SameSite=Lax and Secure with the host prefix on https", () => {
    const value = serializeCookie(cookieName("s", true), "v", { secure: true });
    expect(value).toBe("__Host-s=v; Path=/; HttpOnly; SameSite=Lax; Secure");
    expect(cookieName("s", false)).toBe("s");
  });
  it("clears by expiring", () => {
    expect(clearCookie("s", false)).toContain("Max-Age=0");
  });
});

describe("oauth state", () => {
  const state = createOAuthState(secret, now);
  const check = (over: Partial<Parameters<typeof verifyOAuthState>[0]> = {}) =>
    verifyOAuthState({ secret, fromQuery: state, fromCookie: state, now, ...over });
  it("accepts the matching pair", () => {
    expect(check()).toBe(true);
  });
  it("rejects missing, mismatched, expired, forged and wrong-secret states", () => {
    expect(check({ fromQuery: null })).toBe(false);
    expect(check({ fromCookie: undefined })).toBe(false);
    expect(check({ fromCookie: createOAuthState(secret, now) })).toBe(false);
    expect(check({ now: new Date(now.getTime() + OAUTH_STATE_TTL_MS + 1) })).toBe(false);
    expect(check({ secret: "x".repeat(40) })).toBe(false);
    const forged = `${state}.extra`;
    expect(check({ fromQuery: forged, fromCookie: forged })).toBe(false);
  });
});

describe("PKCE verifier", () => {
  const state = createOAuthState(secret, now);
  it("is the same for a state and secret, and RFC 7636 sized", () => {
    const verifier = pkceVerifierFor(secret, state);
    expect(verifier).toBe(pkceVerifierFor(secret, state));
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  it("differs for another state or secret and never equals the state's signature", () => {
    const verifier = pkceVerifierFor(secret, state);
    expect(pkceVerifierFor(secret, createOAuthState(secret, now))).not.toBe(verifier);
    expect(pkceVerifierFor("x".repeat(40), state)).not.toBe(verifier);
    expect(state.endsWith(verifier)).toBe(false);
  });
});
