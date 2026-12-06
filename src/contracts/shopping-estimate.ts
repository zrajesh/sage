/**
 * Shopping run estimate (SHOP-6 start form, design 04 section 13a: "Shows the search-credit
 * estimate"). Responsibility: say before a run starts how many searches, pages and tokens it may
 * use. Public: estimateShopping().
 * The figures are planning numbers (architecture 04: "Estimate, to be measured"): the worst case is
 * one model read per page, when no page declares structured product data.
 */
import { MAX_SHOPPING_PAGES, type ShoppingEstimate } from "./shopping";

/** Planning figures per call, in tokens (input and output together). */
const TOKENS = { criteria: 2_000, extractPerPage: 6_000 };
/** One search for the product and its must-haves, one for its reviews. */
const SEARCHES = 2;

export function estimateShopping(): ShoppingEstimate {
  const { criteria, extractPerPage } = TOKENS;
  const tokens = criteria + MAX_SHOPPING_PAGES * extractPerPage;
  return { tokens, searchCredits: SEARCHES, pages: MAX_SHOPPING_PAGES };
}
