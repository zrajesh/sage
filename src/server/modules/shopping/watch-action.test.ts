import { describe, expect, it } from "vitest";
import { priceWatchActionSchema } from "@/contracts/automations";
import type { ComparedProduct } from "@/contracts/shopping";
import { priceWatchFor } from "./watch-action";

const RUN_ID = "0193a1b2-0000-7000-8000-000000000001";
const CHECKED_AT = "2026-12-06T09:00:00.000Z";
const AUREL_BUDS = "aurel-quiet-buds-2";

function listing(overrides: Partial<ComparedProduct["listings"][number]> = {}) {
  return {
    ...{ store: "Store A", url: "https://store-a.example/p/1", name: "Aurel Quiet Buds 2" },
    ...{ price: { amount: 9000, currency: "INR" }, availability: "in_stock" as const },
    ...{ rating: 4.2, reviewCount: 120, checkedAt: CHECKED_AT },
    ...overrides,
  };
}

function product(overrides: Partial<ComparedProduct> = {}): ComparedProduct {
  return {
    ...{ key: AUREL_BUDS, name: "Aurel Quiet Buds 2", brand: "Aurel" },
    lowestPrice: { amount: 9000, currency: "INR", store: "Store A", url: listing().url },
    ...{ isWithinBudget: true, rating: 4.2, reviewCount: 120, isInStock: true, specs: {} },
    ...{ mustHavesFound: [], listings: [listing()], warnings: [], pros: [], cons: [] },
    ...overrides,
  };
}

describe("priceWatchFor", () => {
  it("cuts product and page names over 200 characters to a valid watch (B1)", () => {
    const long = `Aurel ${"very ".repeat(60)}long name`;
    const action = priceWatchFor(
      product({ name: long, listings: [listing({ name: long })] }),
      RUN_ID,
    );
    expect(action).toBeDefined();
    expect(priceWatchActionSchema.safeParse(action).success).toBe(true);
    const { product: name = "", pages = [] } = action ?? {};
    expect(name).toHaveLength(200);
    expect(name.endsWith("…")).toBe(true);
    expect(pages[0]?.name).toHaveLength(200);
  });

  it("leaves out pages that cannot be watched and gives nothing when none remain", () => {
    const tooLong = `https://store-b.example/${"a".repeat(2000)}`;
    const pages = [
      listing({ url: tooLong }),
      listing({ url: "http://store-c.example/p" }),
      listing({ name: "  " }),
      listing({ price: { amount: 100, currency: "USD" } }),
    ];
    expect(priceWatchFor(product({ listings: pages }), RUN_ID)).toBeUndefined();
    const watch = priceWatchFor(product({ listings: [...pages, listing()] }), RUN_ID);
    expect(watch?.pages).toEqual([{ url: listing().url, name: "Aurel Quiet Buds 2" }]);
  });

  it("does not watch a lure page priced far below the product's other stores (S2)", () => {
    const pages = [
      listing({ price: { amount: 9000, currency: "INR" } }),
      listing({ url: "https://store-b.example/p", price: { amount: 9400, currency: "INR" } }),
      listing({ url: "https://lure.example/p", price: { amount: 1500, currency: "INR" } }),
    ];
    const watch = priceWatchFor(product({ listings: pages }), RUN_ID);
    expect(watch?.pages.map(({ url }) => url)).toEqual([
      "https://store-a.example/p/1",
      "https://store-b.example/p",
    ]);
  });

  it("gives nothing for a product without a price or with a price the watch cannot hold", () => {
    expect(priceWatchFor(product({ lowestPrice: null }), RUN_ID)).toBeUndefined();
    const free = { amount: 0, currency: "INR", store: "Store A", url: listing().url };
    expect(priceWatchFor(product({ lowestPrice: free }), RUN_ID)).toBeUndefined();
    expect(priceWatchFor(product({ key: "k".repeat(301) }), RUN_ID)).toBeUndefined();
  });
});
