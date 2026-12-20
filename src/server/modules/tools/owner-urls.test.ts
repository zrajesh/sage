import { describe, expect, it } from "vitest";
import { isOwnerUrl, MAX_OWNER_URLS, ownerUrlsOf } from "./owner-urls";

describe("ownerUrlsOf", () => {
  it("takes http(s) addresses from the owner's words, without closing punctuation", () => {
    const texts = [
      "Read https://docs.example.com/guide?a=1. Then (see http://wiki.example.org/x).",
      "Again https://docs.example.com/guide?a=1, and ftp://files.example.com/y",
    ];
    expect(ownerUrlsOf(texts)).toEqual([
      "https://docs.example.com/guide?a=1",
      "http://wiki.example.org/x",
    ]);
  });

  it("normalizes a bare host and keeps the newest addresses when there are too many", () => {
    expect(ownerUrlsOf(["go to https://Example.com"])).toEqual(["https://example.com/"]);
    const many = Array.from({ length: MAX_OWNER_URLS + 3 }, (_, i) => `https://a.example/${i}`);
    const kept = ownerUrlsOf([many.join(" ")]);
    expect(kept).toHaveLength(MAX_OWNER_URLS);
    expect(kept[0]).toBe("https://a.example/3");
  });
});

describe("isOwnerUrl", () => {
  const owner = ["https://docs.example.com/guide?a=1"];

  it("accepts the owner's address as written or as the parser writes it", () => {
    expect(isOwnerUrl("https://docs.example.com/guide?a=1", owner)).toBe(true);
    expect(isOwnerUrl("https://DOCS.example.com/guide?a=1", owner)).toBe(true);
  });

  it("refuses an address the model built or changed", () => {
    for (const changed of [
      "https://docs.example.com/guide?a=1&q=secret",
      "https://docs.example.com/guide",
      "https://docs.example.com/guide?a=2",
      "http://docs.example.com/guide?a=1",
      "not a url",
      42,
    ]) {
      expect(isOwnerUrl(changed, owner)).toBe(false);
    }
  });
});
