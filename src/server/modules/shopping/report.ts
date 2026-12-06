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
import { groupListings, reviewWarnings, type ProductGroup, type StoreListing } from "./compare";
import { wordsOf } from "./criteria";
import type { ShoppingState, SourcedOpinion } from "./state";

const MAX_OPINIONS_PER_KIND = 4;

const phraseOf = (text: string) => wordsOf(text).join(" ");

/** An opinion belongs to a product when its product name (two words or more) is in a listing name. */
function isAbout(opinion: SourcedOpinion, group: ProductGroup): boolean {
  const named = phraseOf(opinion.product);
  if (named.split(" ").length < 2) return false;
  return group.listings.some(({ name }) => phraseOf(name).includes(named));
}

function lowestPriceOf(listings: readonly StoreListing[]): ComparedProduct["lowestPrice"] {
  const buyable = listings.filter(({ price, availability }) => {
    return price !== null && availability !== "out_of_stock";
  });
  const [lowest] = buyable.sort((a, b) => (a.price?.amount ?? 0) - (b.price?.amount ?? 0));
  if (lowest === undefined) return null;
  const { price, store, url } = lowest;
  return price === null ? null : { ...price, store, url };
}

function ratingOf(listings: readonly StoreListing[]) {
  const rated = listings.filter(({ rating }) => rating !== null);
  const reviewCount = listings.reduce((sum, { reviewCount: count }) => sum + (count ?? 0), 0);
  const weights = rated.reduce((sum, { reviewCount: count }) => sum + (count ?? 1), 0);
  const weighted = rated.reduce(
    (sum, { rating, reviewCount: count }) => sum + (rating ?? 0) * (count ?? 1),
    0,
  );
  const rating = weights === 0 ? null : Math.round((weighted / weights) * 10) / 10;
  return { rating, reviewCount };
}

function productOf(
  group: ProductGroup,
  context: { criteria: ShoppingCriteria; opinions: readonly SourcedOpinion[] },
): ComparedProduct {
  const { key, listings } = group;
  const { criteria, opinions } = context;
  const { budget, mustHaves } = criteria;
  const [first] = listings;
  const { name = key, brand = null } = first ?? {};
  const lowestPrice = lowestPriceOf(listings);
  const about = opinions.filter((opinion) => isAbout(opinion, group));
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
        ...{ store, url, name, price, availability, rating, reviewCount, checkedAt },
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
  const products = groupListings(listings).map((group) => productOf(group, { criteria, opinions }));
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
