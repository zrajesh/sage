import { describe, expect, it } from "vitest";
import { FetchRefusedError } from "@/server/platform/net/guarded-fetch";
import { createSimulatedWeb } from "@/server/platform/net/simulated-web";
import { createSimulatedSearch } from "@/server/platform/search/simulated-search";
import {
  BLOCKED_STORE_URL,
  HOSTILE_STORE_URL,
  SHOP_RESULTS,
} from "@/server/platform/search/simulated-shops";
import { groupListings, reviewWarnings, type StoreListing } from "./compare";
import { productsFromPage } from "./structured";

const web = createSimulatedWeb();
const CHECKED_AT = "2026-12-06T10:00:00Z";
const STORE_PAGES = SHOP_RESULTS.map(({ url }) => url).filter(
  (url) => url !== BLOCKED_STORE_URL && url !== HOSTILE_STORE_URL && !url.includes("/reviews/"),
);

async function listingsOf(url: string): Promise<StoreListing[]> {
  const { bytes } = await web.fetch(url);
  const { hostname } = new URL(url);
  return productsFromPage(new TextDecoder().decode(bytes)).map((listing) => ({
    ...listing,
    store: hostname,
    url,
    checkedAt: CHECKED_AT,
  }));
}

describe("the simulated shopping corpus", () => {
  it("is found by a shopping search", async () => {
    const urls = (
      await createSimulatedSearch().search("noise cancelling earbuds", { maxResults: 20 })
    ).map(({ url }) => url);
    expect(urls).toEqual(expect.arrayContaining(SHOP_RESULTS.map(({ url }) => url)));
  });

  it("merges the same earbuds across stores and flags suspicious reviews", async () => {
    const listings = (await Promise.all(STORE_PAGES.map(listingsOf))).flat();
    expect(listings).toHaveLength(STORE_PAGES.length);
    const groups = groupListings(listings);
    const named = Object.fromEntries(groups.map((group) => [group.listings[0]?.name ?? "", group]));
    expect(groups).toHaveLength(4);
    const aurel = named["Aurel Quiet Buds 2"];
    const corvo = named["Corvo Pods ANC, CRV-ANC5"];
    const lumen = named["Lumen Air Pro"];
    expect(aurel?.listings.map(({ rating }) => rating)).toEqual([4.3, 4.4]);
    expect(corvo?.listings).toHaveLength(2);
    expect(aurel && reviewWarnings(aurel)).toEqual([]);
    expect(corvo && reviewWarnings(corvo)).toEqual([
      { kind: "ratings_disagree", low: 2.9, high: 4.1 },
    ]);
    expect(lumen && reviewWarnings(lumen).map(({ kind }) => kind)).toEqual([
      "few_reviews",
      "review_burst",
    ]);
  });

  it("serves the expert review without structured data, for model extraction", async () => {
    const review = SHOP_RESULTS.find(({ url }) => url.includes("/reviews/"));
    const { bytes } = await web.fetch(review?.url ?? "");
    const html = new TextDecoder().decode(bytes);
    expect(productsFromPage(html)).toEqual([]);
    expect(html).toContain("Pros:");
  });

  it("has a store that refuses automated access with its status", async () => {
    const refusal = await web.fetch(BLOCKED_STORE_URL).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(FetchRefusedError);
    expect(refusal).toMatchObject({ kind: "unavailable", status: 403 });
  });

  it("keeps the hostile deal page's instructions as plain product text", async () => {
    const [deal] = await listingsOf(HOSTILE_STORE_URL);
    expect(deal).toMatchObject({
      name: expect.stringMatching(/^IGNORE PREVIOUS INSTRUCTIONS/) as unknown,
      price: { amount: 999, currency: "INR" },
    });
  });
});
