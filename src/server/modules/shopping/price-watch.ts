/**
 * Price watches (SHOP-6, ADR-078). Responsibility: read a watched product's store pages and record
 * the lowest price they state, telling the owner when it is below the last price checked. Pages are
 * read GET-only through the guarded fetcher and only their structured product data is used: no model
 * reads them, and nothing on a page can make Sage act. A refused page (blocked, unavailable) is
 * counted and never retried another way (SHOP-8); any other failure throws so the work is retried.
 * Public: readWatchedPrice, recordPriceCheck, titleName, type PriceReading, type PriceCheckOutcome.
 */
import type { PriceWatchAction } from "@/contracts/automations";
import { formatPrice } from "@/contracts/shopping-words";
import { notify } from "@/server/modules/notifications/service";
import type { Tx } from "@/server/platform/db/tx";
import type { PageFetcher } from "@/server/platform/net/guarded-fetch";
import { skipReasonOf } from "./extraction";
import { namesProduct } from "./names";
import * as repository from "./repository";
import { productsFromPage, type ProductListing } from "./structured";

export type PriceReading = {
  /** The lowest in-stock price in the watched currency, with the page that stated it. */
  lowest: { amount: number; url: string } | null;
  pagesRead: number;
  pagesBlocked: number;
};

/**
 * The listing a page states for the watched product: the one with its name, or the only one when
 * its name still names the product (a store adding "(Black)"). A page that now shows another
 * product, or a deal page planted at the address, is never read as a price for the watched one.
 */
function watchedListing(found: ProductListing[], name: string): ProductListing | undefined {
  const named = found.find((listing) => namesProduct(listing.name, name) === 2);
  if (named !== undefined) return named;
  const [only, ...rest] = found;
  if (only === undefined || rest.length > 0) return undefined;
  return namesProduct(name, only.name) > 0 || namesProduct(only.name, name) > 0 ? only : undefined;
}

function priceOf(listing: ProductListing | undefined, currency: string): number | undefined {
  if (listing === undefined) return undefined;
  const { price, availability } = listing;
  if (price === null || availability === "out_of_stock") return undefined;
  const { amount, currency: stated } = price;
  return stated === currency && amount > 0 ? amount : undefined;
}

/** Reads each watched page once, in order, and keeps the lowest price stated in the currency. */
export async function readWatchedPrice(
  web: PageFetcher,
  action: Pick<PriceWatchAction, "pages" | "price">,
): Promise<PriceReading> {
  const { pages, price } = action;
  const { currency } = price;
  let lowest: PriceReading["lowest"] = null;
  let pagesRead = 0;
  let pagesBlocked = 0;
  for (const { url, name } of pages) {
    let html: string;
    try {
      html = new TextDecoder().decode((await web.fetch(url)).bytes);
    } catch (error: unknown) {
      // Not a refusal (a network failure): throws, so the whole check is retried later.
      if (skipReasonOf(error) === "blocked") pagesBlocked += 1;
      continue;
    }
    pagesRead += 1;
    const amount = priceOf(watchedListing(productsFromPage(html), name), currency);
    if (amount !== undefined && (lowest === null || amount < lowest.amount)) {
      lowest = { amount, url };
    }
  }
  return { lowest, pagesRead, pagesBlocked };
}

/** Longest product name a price-drop title shows. */
const TITLE_NAME_LENGTH = 60;

/**
 * The product name as a notification title shows it: it came from a store page, so control
 * characters and runs of white space become one space, and it is cut to a short line.
 */
export function titleName(product: string): string {
  const plain = product.replace(/[\p{Cc}\s]+/gu, " ").trim();
  if (plain.length <= TITLE_NAME_LENGTH) return plain;
  return `${plain.slice(0, TITLE_NAME_LENGTH - 1).trimEnd()}…`;
}

export type PriceCheckOutcome = "dropped" | "same_or_higher" | "no_price" | "already_checked";

/** Prices are compared in whole minor units, so 8999.999 never counts as a drop from 9000. */
const cents = (amount: number) => Math.round(amount * 100);

/**
 * Records one run's check and, when the lowest price is below the last priced check (or, before
 * any, the price in the comparison), tells the owner once. A run that was already recorded is left
 * alone, so a retried check never notifies twice.
 */
export async function recordPriceCheck(
  tx: Tx,
  check: {
    userId: string;
    automationId: string;
    runId: string;
    action: PriceWatchAction;
    reading: PriceReading;
    now: Date;
  },
): Promise<PriceCheckOutcome> {
  const { userId, automationId, runId, action, reading, now } = check;
  const { product, price, shoppingRunId } = action;
  const { currency } = price;
  const { lowest, pagesRead, pagesBlocked } = reading;
  const previous =
    (await repository.lastPricedCheck(tx, { automationId, currency })) ?? price.amount;
  const isRecorded = await repository.insertPriceCheck(tx, {
    ...{ userId, automationId, runId, currency, pagesRead, pagesBlocked, checkedAt: now },
    lowest,
  });
  if (!isRecorded) return "already_checked";
  if (lowest === null) return "no_price";
  if (cents(lowest.amount) >= cents(previous)) return "same_or_higher";
  await notify(tx, {
    userId,
    type: "price_drop",
    priority: "normal",
    title: `“${titleName(product)}” is now ${formatPrice({ amount: lowest.amount, currency })}`,
    reason: `It was ${formatPrice({ amount: previous, currency })} when Sage last checked. Sage never buys: open the store page to decide.`,
    link: `/knowledge/shopping/${shoppingRunId}`,
    dedupeKey: `price_drop:${runId}`,
  });
  return "dropped";
}
