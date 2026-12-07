import { describe, expect, it } from "vitest";
import { MAX_BROWSER_SITES } from "@/contracts/browser";
import { MAX_ALLOWED_HOSTS, parseAllowedHosts } from "./allowed-hosts";

describe("parseAllowedHosts", () => {
  it("keeps canonical host names in order without repeats, and accepts pasted addresses", () => {
    expect(
      parseAllowedHosts(["Docs.Example.", "https://docs.example/page", "shop.example.org"]),
    ).toEqual({ hosts: ["docs.example", "shop.example.org"] });
  });

  it("reports entries that can never be allowed", () => {
    const entries = [
      "localhost",
      "10.0.0.1",
      "intranet",
      "printer.local",
      "http://a.example",
      "ok.example",
    ];
    expect(parseAllowedHosts(entries)).toEqual({ invalid: entries.slice(0, 5) });
  });

  it("refuses a list over the limit", () => {
    const many = Array.from({ length: MAX_ALLOWED_HOSTS + 1 }, (_, i) => `site${i}.example`);
    expect(parseAllowedHosts(many)).toEqual({ tooMany: true });
  });
});

describe("limits", () => {
  it("the interface and the server agree on the number of sites", () => {
    expect(MAX_ALLOWED_HOSTS).toBe(MAX_BROWSER_SITES);
  });
});
