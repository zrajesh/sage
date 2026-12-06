/**
 * The price-watch action for a compared product (SHOP-6, ADR-078). Responsibility: turn a product of
 * a finished comparison into a valid watch, or nothing. Public: priceWatchFor.
 */
import {
  MAX_WATCHED_PAGES,
  priceWatchActionSchema,
  type PriceWatchAction,
} from "@/contracts/automations";
import type { ComparedProduct } from "@/contracts/shopping";
import { withoutPriceOutliers } from "./compare";

/** Longest product or page name a price watch keeps; longer names are cut with an ellipsis. */
const WATCHED_NAME_LENGTH = 200;
const MAX_WATCHED_URL_LENGTH = 2000;

function clipName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length <= WATCHED_NAME_LENGTH) return trimmed;
  return `${trimmed.slice(0, WATCHED_NAME_LENGTH - 1).trimEnd()}…`;
}

/**
 * The watch for a compared product: its priced store pages in the lowest price's currency, with
 * names cut to the watch's limits. Undefined when nothing priced can be watched or the result would
 * not be a valid watch (an invalid stored action would break every automation read, B1).
 */
export function priceWatchFor(
  product: ComparedProduct,
  shoppingRunId: string,
): PriceWatchAction | undefined {
  const { key: productKey, name, lowestPrice, listings } = product;
  if (lowestPrice === null) return undefined;
  const { amount, currency } = lowestPrice;
  const pages = withoutPriceOutliers(listings)
    .filter(({ price, url }) => price?.currency === currency && url.startsWith("https://"))
    .filter(
      ({ url, name: pageName }) => url.length <= MAX_WATCHED_URL_LENGTH && pageName.trim() !== "",
    )
    .slice(0, MAX_WATCHED_PAGES)
    .map(({ url, name: pageName }) => ({ url, name: clipName(pageName) }));
  if (pages.length === 0) return undefined;
  const price = { amount, currency };
  const action = {
    ...{ type: "price_watch", product: clipName(name), pages, price },
    ...{ shoppingRunId, productKey },
  };
  const { success, data } = priceWatchActionSchema.safeParse(action);
  return success ? data : undefined;
}
