/**
 * Structured product data from a store or review page (SHOP-3: prefer structured page data).
 * Responsibility: read the page's JSON-LD `Product` records (schema.org) into checked listings with
 * price, rating, review count, availability, identifiers, review dates and a few specs. Anything
 * that does not match the expected shape is dropped, never guessed. Page content is untrusted: the
 * scan is a single forward pass with size limits, and nothing read here is ever an instruction.
 * Public: productsFromPage, type ProductListing, type Availability.
 */
import { z } from "zod";

export type Availability = "in_stock" | "out_of_stock" | "preorder" | "unknown";

export type ProductListing = {
  name: string;
  brand: string | null;
  /** GTIN, MPN or SKU values, lower case without spaces or dashes. */
  ids: string[];
  price: { amount: number; currency: string } | null;
  availability: Availability;
  /** Out of 5, whatever scale the page used. */
  rating: number | null;
  reviewCount: number | null;
  /** ISO dates of the individual reviews the page lists, for burst checks. */
  reviewDates: string[];
  specs: Record<string, string>;
};

const MAX_BLOCKS = 10;
const MAX_BLOCK_CHARS = 200_000;
const MAX_PRODUCTS = 20;
const MAX_SPECS = 12;
const MAX_REVIEWS = 200;
const OPEN = '<script type="application/ld+json"';
const CLOSE = "</script>";

/** The text of each JSON-LD script block, in order, read in one forward pass. */
function jsonLdBlocks(html: string): string[] {
  const lower = html.toLowerCase();
  const blocks: string[] = [];
  let at = lower.indexOf(OPEN);
  while (at !== -1 && blocks.length < MAX_BLOCKS) {
    const start = lower.indexOf(">", at + OPEN.length);
    const end = start === -1 ? -1 : lower.indexOf(CLOSE, start);
    if (end === -1) break;
    if (end - start <= MAX_BLOCK_CHARS) blocks.push(html.slice(start + 1, end));
    at = lower.indexOf(OPEN, end + CLOSE.length);
  }
  return blocks;
}

const shortText = z.string().trim().min(1).max(300);
const numberLike = z.union([
  z.number(),
  z
    .string()
    .trim()
    .regex(/^\d+(\.\d+)?$/)
    .transform(Number),
]);
const one = <T extends z.ZodType>(schema: T) =>
  z.union([schema, z.array(schema)]).transform((value) => (Array.isArray(value) ? value : [value]));

const offerSchema = z.object({
  price: numberLike.optional(),
  lowPrice: numberLike.optional(),
  priceCurrency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  availability: z.string().max(200).optional(),
});
const ratingSchema = z.object({
  ratingValue: numberLike,
  bestRating: numberLike.optional(),
  reviewCount: numberLike.optional(),
  ratingCount: numberLike.optional(),
});
const reviewSchema = z.object({ datePublished: z.string().max(40).optional() });
const propertySchema = z.object({ name: shortText, value: z.union([shortText, z.number()]) });
const productSchema = z.object({
  name: shortText,
  brand: z.union([shortText, z.object({ name: shortText })]).optional(),
  gtin13: z.string().max(40).optional(),
  gtin: z.string().max(40).optional(),
  mpn: z.string().max(80).optional(),
  sku: z.string().max(80).optional(),
  offers: one(offerSchema).optional(),
  aggregateRating: ratingSchema.optional(),
  review: one(reviewSchema).optional(),
  additionalProperty: z.array(propertySchema).optional(),
});
type Product = z.infer<typeof productSchema>;

const AVAILABILITY: readonly [string, Availability][] = [
  ["instock", "in_stock"],
  ["outofstock", "out_of_stock"],
  ["soldout", "out_of_stock"],
  ["preorder", "preorder"],
];

function availabilityOf(value: string | undefined): Availability {
  const key = (value ?? "").toLowerCase().replace(/[^a-z]/g, "");
  return AVAILABILITY.find(([word]) => key.endsWith(word))?.[1] ?? "unknown";
}

/** Every object in a JSON-LD document whose type is Product (top level, arrays or `@graph`). */
function productNodes(value: unknown, depth = 0): unknown[] {
  if (depth > 3 || value === null || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap((item) => productNodes(item, depth + 1));
  const type: unknown = Reflect.get(value, "@type");
  const isProduct = type === "Product" || (Array.isArray(type) && type.includes("Product"));
  return isProduct ? [value] : productNodes(Reflect.get(value, "@graph"), depth + 1);
}

const normalId = (id: string) => id.toLowerCase().replace(/[\s-]/g, "");

function priceOf(offers: Product["offers"]) {
  const priced = (offers ?? []).flatMap(({ price, lowPrice, priceCurrency, availability }) => {
    const amount = price ?? lowPrice;
    return amount === undefined || priceCurrency === undefined || amount <= 0
      ? []
      : [{ amount, currency: priceCurrency, availability }];
  });
  const [lowest] = priced.sort((a, b) => a.amount - b.amount);
  if (lowest === undefined) {
    return { price: null, availability: availabilityOf(offers?.[0]?.availability) };
  }
  const { amount, currency, availability } = lowest;
  return { price: { amount, currency }, availability: availabilityOf(availability) };
}

function ratingOf(rating: Product["aggregateRating"]) {
  if (rating === undefined) return { rating: null, reviewCount: null };
  const { ratingValue, bestRating = 5, reviewCount, ratingCount } = rating;
  const outOfFive = bestRating > 0 ? (ratingValue / bestRating) * 5 : Number.NaN;
  const valid = Number.isFinite(outOfFive) && outOfFive >= 0 && outOfFive <= 5;
  return {
    rating: valid ? Math.round(outOfFive * 10) / 10 : null,
    reviewCount: countOf(reviewCount ?? ratingCount),
  };
}

/** A review count from a page: only a whole number of zero or more counts (B2). */
function countOf(value: number | undefined): number | null {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function listingOf(product: Product): ProductListing {
  const { name, brand, offers, aggregateRating, review = [], additionalProperty = [] } = product;
  const { gtin13, gtin, mpn, sku } = product;
  const reviewDates = review
    .slice(0, MAX_REVIEWS)
    .flatMap(({ datePublished }) =>
      datePublished !== undefined && !Number.isNaN(Date.parse(datePublished))
        ? [new Date(datePublished).toISOString().slice(0, 10)]
        : [],
    );
  const specs = Object.fromEntries(
    additionalProperty.slice(0, MAX_SPECS).map(({ name: key, value }) => [key, String(value)]),
  );
  return {
    name,
    brand: brand === undefined ? null : typeof brand === "string" ? brand : brand.name,
    ids: [gtin13, gtin, mpn, sku].flatMap((id) =>
      id === undefined || id.trim() === "" ? [] : [normalId(id)],
    ),
    ...priceOf(offers),
    ...ratingOf(aggregateRating),
    reviewDates,
    specs,
  };
}

/** The checked product listings a page declares in JSON-LD; empty when it declares none. */
export function productsFromPage(html: string): ProductListing[] {
  const listings: ProductListing[] = [];
  for (const block of jsonLdBlocks(html)) {
    let document: unknown;
    try {
      document = JSON.parse(block);
    } catch {
      continue;
    }
    for (const node of productNodes(document)) {
      const { success, data } = productSchema.safeParse(node);
      if (success && listings.length < MAX_PRODUCTS) listings.push(listingOf(data));
    }
  }
  return listings;
}
