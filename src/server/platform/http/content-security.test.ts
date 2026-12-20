import { describe, expect, it } from "vitest";
import { newNonce, pagePolicy, policyNonce } from "./content-security";

describe("page content security policy", () => {
  it("allows scripts only with the nonce and no eval in production", () => {
    const policy = pagePolicy({ nonce: "abc", isDev: false });
    expect(policy).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(policy).not.toContain("unsafe-eval");
    expect(policy).not.toMatch(/script-src[^;]*unsafe-inline/);
    for (const directive of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'"]) {
      expect(policy).toContain(directive);
    }
  });

  it("adds eval for development only", () => {
    expect(pagePolicy({ nonce: "abc", isDev: true })).toContain("'unsafe-eval'");
  });

  it("makes a fresh 128-bit nonce each time", () => {
    const [first, second] = [newNonce(), newNonce()];
    expect(first).not.toBe(second);
    expect(atob(first)).toHaveLength(16);
  });

  it("reads the nonce back from a policy, and nothing from a missing one", () => {
    const nonce = newNonce();
    expect(policyNonce(pagePolicy({ nonce, isDev: false }))).toBe(nonce);
    expect(policyNonce(null)).toBeUndefined();
  });
});
