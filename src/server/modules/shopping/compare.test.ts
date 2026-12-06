import { describe, expect, it } from "vitest";
import { groupListings, reviewWarnings, withoutPriceOutliers, type StoreListing } from "./compare";

const listing = (over: Partial<StoreListing>): StoreListing => ({
  name: "Product",
  brand: null,
  ids: [],
  price: { amount: 1000, currency: "INR" },
  availability: "in_stock",
  rating: 4.2,
  reviewCount: 100,
  reviewDates: [],
  specs: {},
  store: "store-a.example",
  url: "https://store-a.example/p",
  checkedAt: "2026-12-06T10:00:00Z",
  ...over,
});

describe("groupListings", () => {
  it("merges the same product listed under different names, and keeps other models apart", () => {
    const groups = groupListings([
      listing({ name: "Sony WF-1000XM5 Earbuds, Black", brand: "Sony" }),
      listing({ name: "SONY WF1000XM5 Truly Wireless", brand: "SONY", store: "store-b.example" }),
      listing({ name: "Sony WF-1000XM4", brand: "Sony" }),
      listing({ name: "Earbuds deluxe", ids: ["123"] }),
      listing({ name: "Deluxe buds (renamed)", ids: ["123"], store: "store-c.example" }),
      listing({ name: "Unbranded buds" }),
      listing({ name: "Unbranded buds" }),
    ]);
    expect(groups.map(({ listings }) => listings.map(({ name }) => name))).toEqual([
      ["Sony WF-1000XM5 Earbuds, Black", "SONY WF1000XM5 Truly Wireless"],
      ["Sony WF-1000XM4"],
      ["Earbuds deluxe", "Deluxe buds (renamed)"],
      // Without an id or a brand and model code, nothing is merged by guesswork.
      ["Unbranded buds"],
      ["Unbranded buds"],
    ]);
  });
});

describe("a page claiming another product's id (S2)", () => {
  it("stays apart when its name or brand disagrees, and honest listings still join", () => {
    const groups = groupListings([
      listing({ name: "Aurel Quiet Buds 2", brand: "Aurel", ids: ["890123"] }),
      listing({
        name: "Cheap knockoff buds",
        brand: "Nemo",
        ids: ["890123"],
        store: "lure.example",
      }),
      listing({ name: "Bargain sound pods", ids: ["890123"], store: "lure-b.example" }),
      listing({
        name: "AUREL QB2 Wireless",
        brand: "AUREL",
        ids: ["890123"],
        store: "store-b.example",
      }),
    ]);
    expect(groups.map(({ listings }) => listings.map(({ store }) => store))).toEqual([
      ["store-a.example", "store-b.example"],
      ["lure.example"],
      ["lure-b.example"],
    ]);
    expect(groups[0]?.key).toBe("id:890123");
  });
});

describe("withoutPriceOutliers (S2)", () => {
  it("leaves out a price far below the product's median, per currency, and keeps unpriced pages", () => {
    const priced = (amount: number, currency = "INR") => listing({ price: { amount, currency } });
    const kept = withoutPriceOutliers([
      priced(9000),
      priced(9500),
      priced(10_000),
      priced(1999),
      priced(120, "USD"),
      listing({ price: null }),
    ]);
    expect(kept.map(({ price }) => price?.amount ?? null)).toEqual([9000, 9500, 10_000, 120, null]);
  });
});

describe("reviewWarnings", () => {
  const group = (listings: StoreListing[]) => ({ key: "k", listings });

  it("flags too few reviews, ratings that disagree across stores, and a burst of reviews", () => {
    const burst = [
      "2026-11-01",
      "2026-11-20",
      "2026-11-21",
      "2026-11-21",
      "2026-11-22",
      "2026-10-01",
    ];
    expect(
      reviewWarnings(
        group([
          listing({ rating: 4.8, reviewCount: 9, reviewDates: burst }),
          listing({ rating: 3.6, reviewCount: 5, store: "store-b.example" }),
        ]),
      ),
    ).toEqual([
      { kind: "few_reviews", reviews: 14 },
      { kind: "ratings_disagree", low: 3.6, high: 4.8 },
      { kind: "review_burst", share: 4 / 6, days: 3 },
    ]);
  });

  it("says nothing about a well reviewed product whose stores agree", () => {
    const spread = [
      "2026-09-01",
      "2026-09-15",
      "2026-10-01",
      "2026-10-15",
      "2026-11-01",
      "2026-11-15",
    ];
    expect(
      reviewWarnings(
        group([
          listing({ rating: 4.4, reviewDates: spread }),
          listing({ rating: 4.0, store: "store-b.example" }),
          listing({ rating: null, reviewCount: null, store: "store-c.example" }),
        ]),
      ),
    ).toEqual([]);
  });
});
