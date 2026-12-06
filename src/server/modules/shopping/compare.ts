/**
 * Product comparison rules (SHOP-3 merge, SHOP-4 review warnings). Responsibility: group listings
 * of the same product found on different stores under different names, and flag suspicious review
 * signals by fixed, explainable rules. Public: groupListings, reviewWarnings, type StoreListing,
 * type ProductGroup, type ReviewWarning.
 *
 * Same product: a shared GTIN, MPN or SKU; else the same brand and the same model code (the name's
 * tokens that mix letters and digits, without dashes), so "Sony WF-1000XM5 Earbuds, Black" and
 * "SONY WF1000XM5 Truly Wireless" merge while "WF-1000XM4" stays apart. A listing with neither
 * stays on its own rather than being merged by guesswork.
 */
import type { ProductListing } from "./structured";

export type StoreListing = ProductListing & { store: string; url: string; checkedAt: string };

export type ProductGroup = { key: string; listings: StoreListing[] };

export type ReviewWarning =
  | { kind: "few_reviews"; reviews: number }
  | { kind: "ratings_disagree"; low: number; high: number }
  | { kind: "review_burst"; share: number; days: number };

/** Fewer reviews than this across every store is too few to trust the rating. */
export const FEW_REVIEWS = 20;
/** Store ratings this far apart (out of 5) disagree. */
export const RATING_SPREAD = 1;
/** Half or more of the dated reviews within this many days is a burst (with enough reviews). */
export const BURST_DAYS = 3;
const BURST_SHARE = 0.5;
const BURST_MIN_REVIEWS = 6;

const lower = (text: string) => text.toLowerCase();

function modelCodes(name: string): string[] {
  const tokens = lower(name)
    .replace(/(\w)-(?=\w)/g, "$1")
    .split(/[^a-z0-9]+/);
  return tokens.filter((token) => /[a-z]/.test(token) && /\d/.test(token)).sort();
}

function keysOf(listing: StoreListing): string[] {
  const { ids, brand, name } = listing;
  const codes = modelCodes(name);
  const model =
    brand === null || codes.length === 0 ? [] : [`model:${lower(brand)}:${codes.join("+")}`];
  return [...ids.map((id) => `id:${id}`), ...model];
}

/** Groups listings of the same product, in the order each product was first found. */
export function groupListings(listings: readonly StoreListing[]): ProductGroup[] {
  const groups: ProductGroup[] = [];
  const byKey = new Map<string, ProductGroup>();
  for (const [index, listing] of listings.entries()) {
    const keys = keysOf(listing);
    const found = keys.map((key) => byKey.get(key)).find((group) => group !== undefined);
    const group = found ?? { key: keys[0] ?? `single:${String(index)}`, listings: [] };
    if (found === undefined) groups.push(group);
    group.listings.push(listing);
    for (const key of keys) byKey.set(key, group);
  }
  return groups;
}

function burstOf(dates: readonly string[]): ReviewWarning | undefined {
  if (dates.length < BURST_MIN_REVIEWS) return undefined;
  const days = dates
    .map((date) => Date.parse(`${date}T00:00:00Z`) / 86_400_000)
    .sort((a, b) => a - b);
  let best = 0;
  let start = 0;
  for (const [end, day] of days.entries()) {
    while (day - (days[start] ?? day) >= BURST_DAYS) start += 1;
    best = Math.max(best, end - start + 1);
  }
  const share = best / days.length;
  return share >= BURST_SHARE ? { kind: "review_burst", share, days: BURST_DAYS } : undefined;
}

/** A stored review count only counts when it is a whole number of zero or more (B2). */
export function usableReviewCount(count: number | null): number | null {
  return count !== null && Number.isSafeInteger(count) && count >= 0 ? count : null;
}

/** The reviews across a product's store listings, ignoring counts that are not whole numbers. */
export function totalReviews(listings: readonly { reviewCount: number | null }[]): number {
  return listings.reduce((sum, { reviewCount }) => sum + (usableReviewCount(reviewCount) ?? 0), 0);
}

/** The review warnings for one product across its stores; empty when nothing looks suspicious. */
export function reviewWarnings(group: ProductGroup): ReviewWarning[] {
  const { listings } = group;
  const warnings: ReviewWarning[] = [];
  const reviews = totalReviews(listings);
  if (reviews < FEW_REVIEWS) warnings.push({ kind: "few_reviews", reviews });
  const ratings = listings.flatMap(({ rating }) => (rating === null ? [] : [rating]));
  const low = Math.min(...ratings);
  const high = Math.max(...ratings);
  if (ratings.length >= 2 && high - low >= RATING_SPREAD) {
    warnings.push({ kind: "ratings_disagree", low, high });
  }
  const burst = burstOf(listings.flatMap(({ reviewDates }) => reviewDates));
  if (burst !== undefined) warnings.push(burst);
  return warnings;
}
