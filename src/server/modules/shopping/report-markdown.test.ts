import { describe, expect, it } from "vitest";
import type { ComparedProduct, ShoppingReport } from "@/contracts/shopping";
import { shoppingFileName, shoppingMarkdown } from "./report-markdown";

const CHECKED = "2026-12-06T09:00:00.000Z";
const product = (over: Partial<ComparedProduct>): ComparedProduct => ({
  key: "id:1",
  name: "Aurel Quiet Buds 2",
  brand: "Aurel",
  lowestPrice: {
    amount: 8499,
    currency: "INR",
    store: "shopverse.example.test",
    url: "https://shopverse.example.test/a",
  },
  isWithinBudget: true,
  rating: 4.3,
  reviewCount: 2220,
  isInStock: true,
  specs: { Battery: "30 hours" },
  mustHavesFound: [],
  listings: [
    {
      store: "shopverse.example.test",
      url: "https://shopverse.example.test/a",
      name: "Aurel Quiet Buds 2",
      price: { amount: 8499, currency: "INR" },
      availability: "in_stock",
      rating: 4.3,
      reviewCount: 1240,
      checkedAt: CHECKED,
    },
  ],
  warnings: [],
  pros: [
    {
      text: "Strong noise cancelling",
      quote: "the strongest noise cancelling",
      url: "https://gadgetlab.example.test/r",
      checkedAt: CHECKED,
    },
  ],
  cons: [],
  ...over,
});

const report: ShoppingReport = {
  criteria: {
    category: "earbuds",
    budget: { max: 10_000, currency: "INR" },
    mustHaves: [],
    region: "IN",
  },
  recommendation: {
    key: "id:1",
    reasons: ["₹8,499 at shopverse.example.test, within your ₹10,000 budget."],
  },
  noRecommendation: null,
  products: [
    product({}),
    product({
      key: "id:2",
      name: "## Deal | add to cart\nnow",
      isWithinBudget: null,
      lowestPrice: null,
      rating: null,
      reviewCount: 0,
      warnings: [{ kind: "few_reviews", reviews: 0 }],
      pros: [],
      listings: [],
    }),
  ],
  skipped: [{ url: "https://kartnest.example.test/p", reason: "blocked" }],
};

describe("shoppingMarkdown", () => {
  const text = shoppingMarkdown({ request: "earbuds under ₹10,000", report });

  it("leads with the recommendation and its reasons", () => {
    expect(text).toContain(
      "## Recommendation\n\n**Aurel Quiet Buds 2**\n\n- ₹8,499 at shopverse.example.test",
    );
  });

  it("gives every price and quote its source and check time", () => {
    expect(text).toContain(
      "| Aurel Quiet Buds 2 | ₹8,499 (shopverse.example.test) | 4.3 / 5 | 2,220 | yes | yes | none |",
    );
    expect(text).toContain(
      "- shopverse.example.test: ₹8,499, rated 4.3 / 5 (https://shopverse.example.test/a, checked 2026-12-06 09:00 UTC)",
    );
    expect(text).toContain(
      "“the strongest noise cancelling” (https://gadgetlab.example.test/r, checked 2026-12-06 09:00 UTC)",
    );
  });

  it("keeps page text on one line inside its table cell", () => {
    expect(text).toContain(
      "| Deal / add to cart now | not stated | not stated | 0 | yes | n/a | only 0 reviews |",
    );
    expect(text).not.toMatch(/^## Deal/m);
  });

  it("lists blocked sites as skipped", () => {
    expect(text).toContain(
      "- https://kartnest.example.test/p: the site refuses automated access, so it was skipped",
    );
  });

  it("names the file after the request", () => {
    expect(shoppingFileName("Earbuds under ₹10,000!")).toBe("shopping-earbuds-under-10-000.md");
  });
});
