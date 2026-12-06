/**
 * Shopping research contracts shared by the API and the interface (SHOP-1 to SHOP-8, design 04
 * section 13a). Public: startShoppingSchema, shoppingCriteriaSchema, the limits, and their types.
 */
import { z } from "zod";

export const MAX_SHOPPING_REQUEST_LENGTH = 500;
export const MAX_MUST_HAVES = 8;
export const MAX_STORES = 8;
/** INR and India unless the owner says otherwise (SHOP-1, SHOP-2). */
export const DEFAULT_CURRENCY = "INR";
export const DEFAULT_REGION = "IN";

const currency = z
  .string()
  .trim()
  .regex(/^[A-Z]{3}$/);
const label = z.string().trim().min(1).max(80);

export const budgetSchema = z.object({
  max: z.number().positive().max(100_000_000),
  currency,
});
export type Budget = z.infer<typeof budgetSchema>;

/** The start form: what you want, budget, must-haves, stores to include. */
export const startShoppingSchema = z.object({
  request: z.string().trim().min(3).max(MAX_SHOPPING_REQUEST_LENGTH),
  budget: budgetSchema.optional(),
  mustHaves: z.array(label).max(MAX_MUST_HAVES).default([]),
  /** Store hosts to include (for example `shopverse.example`); empty means any store. */
  stores: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9.-]{3,253}$/),
    )
    .max(MAX_STORES)
    .default([]),
  /** The Knowledge collection for the report; without one it goes to "Research reports". */
  collectionId: z.uuid().optional(),
});
export type StartShoppingInput = z.infer<typeof startShoppingSchema>;

/** What the run looks for, checked against the owner's own words before any search. */
export const shoppingCriteriaSchema = z.object({
  category: label,
  budget: budgetSchema.nullable(),
  mustHaves: z.array(label).max(MAX_MUST_HAVES),
  /** ISO 3166-1 alpha-2 country code of the stores to search. */
  region: z.string().regex(/^[A-Z]{2}$/),
});
export type ShoppingCriteria = z.infer<typeof shoppingCriteriaSchema>;

const sourcedText = z.object({
  text: z.string(),
  quote: z.string(),
  url: z.string(),
  checkedAt: z.iso.datetime(),
});
const priceSchema = z.object({ amount: z.number(), currency: z.string() });

export const REVIEW_WARNING_KINDS = ["few_reviews", "ratings_disagree", "review_burst"] as const;
export const reviewWarningSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("few_reviews"), reviews: z.number() }),
  z.object({ kind: z.literal("ratings_disagree"), low: z.number(), high: z.number() }),
  z.object({ kind: z.literal("review_burst"), share: z.number(), days: z.number() }),
]);
export type ReviewWarning = z.infer<typeof reviewWarningSchema>;

/** One product across its stores: every value names the store page it came from and when. */
export const comparedProductSchema = z.object({
  key: z.string(),
  name: z.string(),
  brand: z.string().nullable(),
  lowestPrice: priceSchema.extend({ store: z.string(), url: z.string() }).nullable(),
  /** Null when there is no budget or no price to compare. */
  isWithinBudget: z.boolean().nullable(),
  /** Review-weighted average across stores, out of 5. */
  rating: z.number().nullable(),
  reviewCount: z.number().int().nonnegative(),
  isInStock: z.boolean(),
  specs: z.record(z.string(), z.string()),
  mustHavesFound: z.array(z.string()),
  listings: z.array(
    z.object({
      store: z.string(),
      url: z.string(),
      name: z.string(),
      price: priceSchema.nullable(),
      availability: z.enum(["in_stock", "out_of_stock", "preorder", "unknown"]),
      rating: z.number().nullable(),
      reviewCount: z.number().nullable(),
      checkedAt: z.iso.datetime(),
    }),
  ),
  warnings: z.array(reviewWarningSchema),
  pros: z.array(sourcedText),
  cons: z.array(sourcedText),
});
export type ComparedProduct = z.infer<typeof comparedProductSchema>;

export const SKIP_REASONS = ["blocked", "unavailable", "refused", "no_products"] as const;

export const shoppingReportSchema = z.object({
  criteria: shoppingCriteriaSchema,
  recommendation: z.object({ key: z.string(), reasons: z.array(z.string()).min(1) }).nullable(),
  /** Why nothing is recommended, when nothing is. */
  noRecommendation: z.string().nullable(),
  products: z.array(comparedProductSchema),
  skipped: z.array(z.object({ url: z.string(), reason: z.enum(SKIP_REASONS) })),
});
export type ShoppingReport = z.infer<typeof shoppingReportSchema>;
