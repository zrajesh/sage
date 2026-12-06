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
