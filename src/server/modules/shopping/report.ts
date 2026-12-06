/**
 * The shopping comparison and recommendation (SHOP-4, SHOP-5; ADR-076). Responsibility: turn the
 * checked listings and quoted opinions of a finished run into the report: one row per product
 * across its stores, review warnings, pros and cons with their quotes, and a recommendation chosen
 * by fixed rules from checked values only, with its reasons written from those values. No model is
 * involved, so no price, rating or claim can appear that a page did not state.
 * Public: buildShoppingReport(state).
 */
import type { ComparedProduct, ShoppingCriteria, ShoppingReport } from "@/contracts/shopping";
import { formatPrice } from "@/contracts/shopping-words";
import {
  groupListings,
  reviewWarnings,
  totalReviews,
  usableReviewCount,
  withoutPriceOutliers,
  type ProductGroup,
  type StoreListing,
} from "./compare";
import { wordsOf } from "./criteria";
import { namesProduct } from "./names";
import type { ShoppingState, SourcedOpinion } from "./state";

const MAX_OPINIONS_PER_KIND = 4;

/** How well an opinion's product name fits a group: 2 exact name, 1 name inside a listing, 0 none. */
function fitOf(opinion: SourcedOpinion, group: ProductGroup): number {
  return Math.max(0, ...group.listings.map(({ name }) => namesProduct(opinion.product, name)));
}

/**
 * The opinions that belong to each group (keyed by group key). An opinion goes to the one group
 * that fits it best; when two products fit equally (a name shared by "Buds 2" and "Buds Max"), it
 * is left out rather than shown under the wrong product.
 */
function opinionsByGroup(
  groups: readonly ProductGroup[],
  opinions: readonly SourcedOpinion[],
): Map<string, SourcedOpinion[]> {
  const owned = new Map<string, SourcedOpinion[]>(groups.map(({ key }) => [key, []]));
  for (const opinion of opinions) {
    const fits = groups.map((group) => ({ key: group.key, fit: fitOf(opinion, group) }));
    const best = Math.max(0, ...fits.map(({ fit }) => fit));
    const owners = fits.filter(({ fit }) => fit === best && fit > 0);
    const [owner] = owners;
    if (owners.length === 1 && owner !== undefined) owned.get(owner.key)?.push(opinion);
  }
  return owned;
}

function lowestPriceOf(listings: readonly StoreListing[]): ComparedProduct["lowestPrice"] {
  const buyable = withoutPriceOutliers(listings).filter(({ price, availability }) => {
    return price !== null && availability !== "out_of_stock";
  });
  const [lowest] = buyable.sort((a, b) => (a.price?.amount ?? 0) - (b.price?.amount ?? 0));
  if (lowest === undefined) return null;
  const { price, store, url } = lowest;
  return price === null ? null : { ...price, store, url };
}

function ratingOf(listings: readonly StoreListing[]) {
  const rated = listings.filter(({ rating }) => rating !== null);
  const reviewCount = totalReviews(listings);
  const weightOf = (count: number | null) => usableReviewCount(count) ?? 1;
  const weights = rated.reduce((sum, { reviewCount: count }) => sum + weightOf(count), 0);
  const weighted = rated.reduce(
    (sum, { rating, reviewCount: count }) => sum + (rating ?? 0) * weightOf(count),
    0,
  );
  const rating = weights === 0 ? null : Math.round((weighted / weights) * 10) / 10;
  return { rating, reviewCount };
}

function productOf(
  group: ProductGroup,
  context: { criteria: ShoppingCriteria; about: readonly SourcedOpinion[] },
): ComparedProduct {
  const { key, listings } = group;
  const { criteria, about } = context;
  const { budget, mustHaves } = criteria;
  const [first] = listings;
  const { name = key, brand = null } = first ?? {};
  const lowestPrice = lowestPriceOf(listings);
  const sourced = (kind: "pro" | "con") =>
    about
      .filter((opinion) => opinion.kind === kind)
      .slice(0, MAX_OPINIONS_PER_KIND)
      .map(({ text, quote, url, checkedAt }) => ({ text, quote, url, checkedAt }));
  const specs = Object.fromEntries(listings.flatMap((listing) => Object.entries(listing.specs)));
  const described = new Set(
    wordsOf([name, ...Object.entries(specs).flat(), ...about.map(({ text }) => text)].join(" ")),
  );
  return {
    key,
    ...{ name, brand, lowestPrice },
    isWithinBudget: isWithinBudget(lowestPrice, budget),
    ...ratingOf(listings),
    isInStock: listings.some(({ availability }) => availability === "in_stock"),
    specs,
    mustHavesFound: mustHaves.filter((phrase) =>
      wordsOf(phrase).every((word) => described.has(word)),
    ),
    listings: listings.map(
      ({ store, url, name, price, availability, rating, reviewCount, checkedAt }) => ({
        ...{ store, url, name, price, availability, rating, checkedAt },
        reviewCount: usableReviewCount(reviewCount),
      }),
    ),
    warnings: reviewWarnings(group),
    pros: sourced("pro"),
    cons: sourced("con"),
  };
}

/** Null when there is no budget, no price, or the price is in another currency. */
function isWithinBudget(
  price: ComparedProduct["lowestPrice"],
  budget: ShoppingCriteria["budget"],
): boolean | null {
  if (price === null || budget === null) return null;
  const { amount, currency } = price;
  const { max, currency: wanted } = budget;
  return currency === wanted ? amount <= max : null;
}

/** Recommendable: priced, in stock, within any budget, rated, and no review warnings. */
function isEligible(product: ComparedProduct): boolean {
  const { lowestPrice, isWithinBudget, rating, warnings, isInStock } = product;
  return (
    lowestPrice !== null &&
    isInStock &&
    isWithinBudget !== false &&
    rating !== null &&
    warnings.length === 0
  );
}

/** More must-haves, then a higher rating, then more reviews, then a lower price. */
function isBetter(a: ComparedProduct, b: ComparedProduct): boolean {
  const rank = ({ mustHavesFound, rating, reviewCount, lowestPrice }: ComparedProduct) => [
    mustHavesFound.length,
    rating ?? 0,
    reviewCount,
    -(lowestPrice?.amount ?? 0),
  ];
  const [first, second] = [rank(a), rank(b)];
  const order = first.map((value, index) => value - (second[index] ?? 0));
  return (order.find((difference) => difference !== 0) ?? 0) > 0;
}

function reasonsFor(product: ComparedProduct, criteria: ShoppingCriteria): string[] {
  const { lowestPrice, rating, reviewCount, mustHavesFound, pros, listings } = product;
  const { budget, mustHaves } = criteria;
  const reasons: string[] = [];
  if (lowestPrice !== null) {
    const { max: amount, currency } = budget ?? { max: 0, currency: "" };
    const under =
      product.isWithinBudget === true
        ? `, within your ${formatPrice({ amount, currency })} budget`
        : "";
    reasons.push(`${formatPrice(lowestPrice)} at ${lowestPrice.store}${under}.`);
  }
  if (rating !== null) {
    const stores = listings.length === 1 ? "one store" : `${String(listings.length)} stores`;
    reasons.push(
      `Rated ${String(rating)} out of 5 from ${reviewCount.toLocaleString("en-IN")} reviews across ${stores}, with no review warnings.`,
    );
  }
  if (mustHaves.length > 0) {
    // A count of none is not a reason to buy: say plainly that no page stated them.
    reasons.push(
      mustHavesFound.length === 0
        ? `No store page states your must-haves (${mustHaves.join(", ")}); check them yourself.`
        : `Has ${String(mustHavesFound.length)} of your ${String(mustHaves.length)} must-haves: ${mustHavesFound.join(", ")}.`,
    );
  }
  if (pros.length > 0) reasons.push(`Reviewers praise it: “${pros[0]?.quote ?? ""}”.`);
  return reasons;
}

/** The report for a run that has read its pages. */
export function buildShoppingReport(state: ShoppingState): ShoppingReport | undefined {
  const { criteria, listings, opinions, skipped } = state;
  if (criteria === undefined) return undefined;
  const groups = groupListings(listings);
  const owned = opinionsByGroup(groups, opinions);
  const products = groups.map((group) =>
    productOf(group, { criteria, about: owned.get(group.key) ?? [] }),
  );
  const best = products
    .filter(isEligible)
    .reduce<ComparedProduct | undefined>(
      (current, product) =>
        current === undefined || isBetter(product, current) ? product : current,
      undefined,
    );
  return {
    criteria,
    recommendation:
      best === undefined ? null : { key: best.key, reasons: reasonsFor(best, criteria) },
    noRecommendation:
      best === undefined
        ? "No product was in stock within your budget with a rating and no review warnings."
        : null,
    products,
    skipped,
  };
}
