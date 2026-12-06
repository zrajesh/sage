/**
 * The shopping run's state: the shapes the pipeline passes between steps and the schema the stored
 * checkpoint is validated against when a slice reads it back (data model rule: jsonb only with a
 * schema), as for research runs (ADR-065). Public: shoppingStateSchema, SHOPPING_PHASES,
 * SHOPPING_FAILURES, type ShoppingState, type Candidate.
 */
import { z } from "zod";
import { shoppingCriteriaSchema, startShoppingSchema } from "@/contracts/shopping";

const AVAILABILITY = ["in_stock", "out_of_stock", "preorder", "unknown"] as const;

const listingSchema = z.object({
  name: z.string(),
  brand: z.string().nullable(),
  ids: z.array(z.string()),
  price: z.object({ amount: z.number(), currency: z.string() }).nullable(),
  availability: z.enum(AVAILABILITY),
  rating: z.number().nullable(),
  reviewCount: z.number().nullable(),
  reviewDates: z.array(z.string()),
  specs: z.record(z.string(), z.string()),
  store: z.string(),
  url: z.string(),
  checkedAt: z.string(),
});
const opinionSchema = z.object({
  product: z.string(),
  kind: z.enum(["pro", "con"]),
  text: z.string(),
  quote: z.string(),
  url: z.string(),
  checkedAt: z.string(),
});
const skippedSchema = z.object({
  url: z.string(),
  reason: z.enum(["blocked", "unavailable", "refused", "no_products"]),
});

export const SHOPPING_PHASES = [
  "criteria",
  "search",
  "read",
  "needs_input",
  "done",
  "failed",
] as const;
export const SHOPPING_FAILURES = ["bad_model_output", "no_model", "no_products"] as const;

export const shoppingStateSchema = z.object({
  phase: z.enum(SHOPPING_PHASES),
  input: startShoppingSchema,
  criteria: shoppingCriteriaSchema.optional(),
  /** The one question Sage asks when the category is missing (SHOP-1). */
  question: z.string().optional(),
  /** Next query to search, or next candidate to read. */
  cursor: z.number().int().nonnegative(),
  /** Bad model answers in a row for the current step. */
  badAnswers: z.number().int().nonnegative(),
  candidates: z.array(z.object({ url: z.string(), title: z.string() })),
  listings: z.array(listingSchema),
  opinions: z.array(opinionSchema),
  skipped: z.array(skippedSchema),
  failure: z.enum(SHOPPING_FAILURES).optional(),
});

export type ShoppingState = z.infer<typeof shoppingStateSchema>;
export type Candidate = ShoppingState["candidates"][number];
export type SourcedOpinion = ShoppingState["opinions"][number];
