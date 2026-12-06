import { describe, expect, it } from "vitest";
import type { StoreListing } from "./compare";
import { comparedProductSchema } from "@/contracts/shopping";
import { buildShoppingReport } from "./report";
import { shoppingStateSchema, type ShoppingState, type SourcedOpinion } from "./state";

const CHECKED_AT = "2026-12-06T10:00:00Z";

const listing = (name: string, gtin: string): StoreListing => ({
  name,
  brand: "Aurel",
  ids: [gtin],
  price: { amount: 8000, currency: "INR" },
  availability: "in_stock",
  rating: 4.4,
  reviewCount: 400,
  reviewDates: [],
  specs: {},
  store: "store-a.example",
  url: `https://store-a.example/${gtin}`,
  checkedAt: CHECKED_AT,
});

const opinion = (product: string, text: string): SourcedOpinion => ({
  product,
  kind: "pro",
  text,
  quote: text,
  url: "https://reviews.example/earbuds",
  checkedAt: CHECKED_AT,
});

function stateWith(listings: StoreListing[], opinions: SourcedOpinion[]): ShoppingState {
  return shoppingStateSchema.parse({
    phase: "done",
    input: { request: "earbuds", mustHaves: [], stores: [] },
    criteria: { category: "earbuds", budget: null, mustHaves: [], region: "IN" },
    cursor: 0,
    badAnswers: 0,
    candidates: [],
    listings,
    opinions,
    skipped: [],
  });
}

function prosByName(state: ShoppingState) {
  const { products = [] } = buildShoppingReport(state) ?? {};
  return Object.fromEntries(products.map(({ name, pros }) => [name, pros.map(({ text }) => text)]));
}

describe("opinions in the comparison", () => {
  const listings = [
    listing("Aurel Quiet Buds 2", "111"),
    listing("Aurel Quiet Buds Max", "222"),
    listing("Aurel Quiet Buds 2 Lite", "333"),
  ];

  it("gives an opinion to the product it names, not to a product with a similar name", () => {
    const pros = prosByName(
      stateWith(listings, [
        opinion("Aurel Quiet Buds 2", "Strong noise cancelling"),
        opinion("Aurel Quiet Buds Max", "Long battery"),
      ]),
    );
    expect(pros).toEqual({
      "Aurel Quiet Buds 2": ["Strong noise cancelling"],
      "Aurel Quiet Buds Max": ["Long battery"],
      "Aurel Quiet Buds 2 Lite": [],
    });
  });

  it("leaves out an opinion whose name fits two products equally", () => {
    const pros = prosByName(stateWith(listings, [opinion("Aurel Quiet Buds", "Comfortable")]));
    expect(Object.values(pros).flat()).toEqual([]);
  });

  it("matches a shorter name inside one store's longer listing name", () => {
    const pros = prosByName(
      stateWith(
        [listing("Corvo Pods ANC, CRV-ANC5", "444"), listing("Lumen Air Pro", "555")],
        [opinion("Corvo Pods ANC", "Comfortable fit"), opinion("Lumen", "One word is too vague")],
      ),
    );
    expect(pros).toEqual({ "Corvo Pods ANC, CRV-ANC5": ["Comfortable fit"], "Lumen Air Pro": [] });
  });
});

describe("review counts in a stored comparison (B2)", () => {
  it("ignores counts that are not whole numbers, so the comparison still meets its contract", () => {
    const bad = [
      { ...listing("Aurel Quiet Buds 2", "111"), reviewCount: 2.5 },
      { ...listing("Aurel Quiet Buds 2", "111"), store: "store-b.example", reviewCount: -40 },
    ];
    const { products = [] } = buildShoppingReport(stateWith(bad, [])) ?? {};
    expect(products).toHaveLength(1);
    for (const product of products) {
      expect(comparedProductSchema.safeParse(product).success).toBe(true);
      const { reviewCount, listings: compared } = product;
      expect(reviewCount).toBe(0);
      expect(compared.map(({ reviewCount }) => reviewCount)).toEqual([null, null]);
    }
  });
});

describe("the lowest price (S2)", () => {
  it("is never a lure page's price far below the product's other stores", () => {
    const at = (store: string, amount: number): StoreListing => ({
      ...listing("Aurel Quiet Buds 2", "111"),
      ...{ store, url: `https://${store}/p`, price: { amount, currency: "INR" } },
    });
    const state = stateWith(
      [at("a.example", 9000), at("b.example", 9400), at("lure.example", 900)],
      [],
    );
    const [product] = buildShoppingReport(state)?.products ?? [];
    expect(product?.lowestPrice).toMatchObject({ amount: 9000, url: "https://a.example/p" });
  });
});
