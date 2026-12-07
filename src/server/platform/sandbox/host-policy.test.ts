import { describe, expect, it } from "vitest";
import { isAllowedHost, normalizeHost } from "./host-policy";

describe("normalizeHost", () => {
  it("lower-cases a public name and drops a trailing dot", () => {
    expect(normalizeHost(" Docs.Example.ORG. ")).toBe("docs.example.org");
  });

  it.each([
    "",
    "localhost",
    "api.localhost",
    "printer.local",
    "db.internal",
    "router.home.arpa",
    "intranet",
    "10.0.0.1",
    "127.1",
    "169.254.169.254",
    "[::1]",
    "::1",
    "under_score.example.org",
    "-bad.example.org",
    "a..example.org",
    `${"a".repeat(64)}.example.org`,
  ])("refuses %j", (value) => {
    expect(normalizeHost(value)).toBeUndefined();
  });
});

describe("isAllowedHost", () => {
  const allowed = ["docs.example.org", "API.example.com"];

  it("allows an exact match in any case", () => {
    expect(isAllowedHost("docs.example.org", allowed)).toBe(true);
    expect(isAllowedHost("api.example.com.", allowed)).toBe(true);
  });

  it("refuses subdomains, parents and other hosts", () => {
    expect(isAllowedHost("evil.docs.example.org", allowed)).toBe(false);
    expect(isAllowedHost("example.org", allowed)).toBe(false);
    expect(isAllowedHost("docs.example.org.evil.test", allowed)).toBe(false);
  });

  it("never allows an address or local name, even when listed", () => {
    expect(isAllowedHost("127.0.0.1", ["127.0.0.1"])).toBe(false);
    expect(isAllowedHost("localhost", ["localhost"])).toBe(false);
  });
});
