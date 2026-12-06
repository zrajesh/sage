/**
 * Product comparison rules (SHOP-3 merge, SHOP-4 review warnings). Responsibility: group listings
 * of the same product found on different stores under different names, and flag suspicious review
 * signals by fixed, explainable rules. Public: groupListings, reviewWarnings, withoutPriceOutliers,
 * usableReviewCount, totalReviews, type StoreListing,
 * type ProductGroup, type ReviewWarning.
 *
 * Same product: a shared GTIN, MPN or SKU; else the same brand and the same model code (the name's
 * tokens that mix letters and digits, without dashes), so "Sony WF-1000XM5 Earbuds, Black" and
 * "SONY WF1000XM5 Truly Wireless" merge while "WF-1000XM4" stays apart. A listing with neither
 * stays on its own rather than being merged by guesswork. An id joins a listing to a group only
 * when the names agree too, so a page claiming another product's GTIN or MPN stays apart (S2).
 *
 * Prices: a listing priced below half the median of its product's prices in that currency is left
 * out of the lowest price, its link and price watches (withoutPriceOutliers), so one lure page
 * cannot set the price shown to the owner (S2, ADR-080).
 */
import { tokensOf } from "./names";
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

/** Half or more of the shorter name's words appear in the other name. */
const NAME_OVERLAP = 0.5;

/** The brand a listing states, or the first word of its name when it states none. */
function brandOf({ brand, name }: StoreListing): string | undefined {
  return brand === null ? tokensOf(name)[0] : lower(brand);
}

/**
 * Whether two listings' names describe the same product: the same brand (stated, or the first word
 * of the name), or else a shared model code or most of the shorter name's words.
 */
function namesAgree(one: StoreListing, other: StoreListing): boolean {
  const { brand: brandOne, name: nameOne } = one;
  const { brand: brandOther, name: nameOther } = other;
  if (brandOne !== null && brandOther !== null) return lower(brandOne) === lower(brandOther);
  if (brandOf(one) !== undefined && brandOf(one) === brandOf(other)) return true;
  const codes = new Set(modelCodes(nameOne));
  if (modelCodes(nameOther).some((code) => codes.has(code))) return true;
  const words = new Set(tokensOf(nameOne));
  const otherWords = new Set(tokensOf(nameOther));
  const shared = [...otherWords].filter((word) => words.has(word)).length;
  const shorter = Math.min(words.size, otherWords.size);
  return shorter > 0 && shared / shorter >= NAME_OVERLAP;
}

/** The group a listing belongs to: by model code, or by an id when the names agree too. */
function groupFor(
  listing: StoreListing,
  keys: readonly string[],
  byKey: ReadonlyMap<string, ProductGroup>,
): ProductGroup | undefined {
  for (const key of keys) {
    const group = byKey.get(key);
    if (group === undefined) continue;
    const [first] = group.listings;
    if (key.startsWith("model:") || first === undefined || namesAgree(first, listing)) {
      return group;
    }
  }
  return undefined;
}

/** Groups listings of the same product, in the order each product was first found. */
export function groupListings(listings: readonly StoreListing[]): ProductGroup[] {
  const groups: ProductGroup[] = [];
  const byKey = new Map<string, ProductGroup>();
  for (const [index, listing] of listings.entries()) {
    const keys = keysOf(listing);
    const found = groupFor(listing, keys, byKey);
    // A key already taken stays with its first product, so a later honest listing finds it.
    const fresh = keys.find((key) => !byKey.has(key)) ?? `single:${String(index)}`;
    const group = found ?? { key: fresh, listings: [] };
    if (found === undefined) groups.push(group);
    const { listings: members } = group;
    members.push(listing);
    for (const key of keys) if (!byKey.has(key)) byKey.set(key, group);
  }
  return groups;
}

/** Below this share of the median price, a listing's price is not believed (S2). */
const OUTLIER_SHARE = 0.5;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? high : ((sorted[middle - 1] ?? high) + high) / 2;
}

/**
 * The listings whose stated price can be shown and watched: a priced listing far below the median
 * of the product's prices in its currency is left out; listings without a price stay.
 */
export function withoutPriceOutliers<
  T extends { price: { amount: number; currency: string } | null },
>(listings: readonly T[]): T[] {
  const byCurrency = new Map<string, number[]>();
  for (const { price } of listings) {
    if (price === null) continue;
    const { amount, currency } = price;
    byCurrency.set(currency, [...(byCurrency.get(currency) ?? []), amount]);
  }
  const medians = new Map(
    [...byCurrency].map(([currency, amounts]) => [currency, median(amounts)]),
  );
  return listings.filter(({ price }) => {
    if (price === null) return true;
    const { amount, currency } = price;
    return amount >= OUTLIER_SHARE * (medians.get(currency) ?? 0);
  });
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
