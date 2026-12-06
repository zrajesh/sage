/**
 * Shopping module's surface (SHOP-1 to SHOP-8, ADR-076). Responsibility: start a shopping run (row
 * plus queued work in one transaction), show runs and their comparison, cancel, and run one slice of
 * a run for the workflow. Public: estimateShopping, startShopping, listShopping, getShopping,
 * cancelShopping, failUnfinishedShopping, runShoppingSlice, type ShoppingSliceDeps, readWatchedPrice,
 * recordPriceCheck, watchProductPrice.
 * Every function runs in an owner transaction; nothing here reads another owner's rows.
 */
import { estimateShopping } from "@/contracts/shopping-estimate";
import { MAX_WATCHED_PAGES, type PriceWatchAction } from "@/contracts/automations";
import {
  shoppingViewSchema,
  type ComparedProduct,
  type ShoppingDetail,
  type ShoppingView,
  type StartShoppingInput,
} from "@/contracts/shopping";
import { listPriceWatches, watchPrice } from "@/server/modules/automations/service";
import { collectionExists } from "@/server/modules/knowledge/service";
import { enqueueWorkflow } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import { initialShoppingState } from "./pipeline";
import { buildShoppingReport } from "./report";
import * as repository from "./repository";
import { shoppingStateSchema } from "./state";

export { estimateShopping } from "@/contracts/shopping-estimate";
export { runShoppingSlice, type ShoppingSliceDeps } from "./slice";
export {
  readWatchedPrice,
  recordPriceCheck,
  type PriceCheckOutcome,
  type PriceReading,
} from "./price-watch";

const LIST_LIMIT = 50;

export async function startShopping(
  tx: Tx,
  { userId, input }: { userId: string; input: StartShoppingInput },
): Promise<string> {
  const { request, collectionId } = input;
  if (collectionId !== undefined && !(await collectionExists(tx, collectionId))) {
    throw errors.invalidInput("That collection does not exist.", { fields: ["collectionId"] });
  }
  const id = uuidv7();
  const { tokens: estimatedTokens } = estimateShopping();
  const state = initialShoppingState(input);
  await repository.insertRun(tx, { id, userId, request, state, estimatedTokens, collectionId });
  await enqueueWorkflow(tx, {
    userId,
    kind: "shopping_run",
    subjectId: id,
    input: { runId: id },
  });
  return id;
}

/** Progress read from the stored state; an unreadable state shows as failed. */
function progressOf(stored: unknown) {
  const { success, data: state } = shoppingStateSchema.safeParse(stored);
  if (!success) {
    const none = { step: "failed", question: null, pagesFound: 0, pagesRead: 0 };
    return { ...none, report: null, isReadable: false };
  }
  const { phase, question = null, candidates, cursor } = state;
  // The cursor counts searches until reading starts, then pages tried (read or skipped).
  const pagesRead = phase === "search" || candidates.length === 0 ? 0 : cursor;
  const report = phase === "done" ? (buildShoppingReport(state) ?? null) : null;
  const progress = { step: phase, question, pagesFound: candidates.length, pagesRead };
  return { ...progress, report, isReadable: true };
}

function toView(row: repository.RunRow): ShoppingView {
  const { id, request, status, estimated_tokens, resume_at, failure_code } = row;
  const { document_id, created_at, finished_at } = row;
  const { isReadable, ...progress } = progressOf(row.state);
  return shoppingViewSchema.parse({
    ...{ id, request, status, ...progress },
    estimatedTokens: estimated_tokens,
    resumeAt: resume_at?.toISOString() ?? null,
    failureCode: failure_code ?? (isReadable ? null : "unreadable_state"),
    documentId: document_id,
    createdAt: created_at.toISOString(),
    finishedAt: finished_at?.toISOString() ?? null,
  });
}

export async function listShopping(tx: Tx): Promise<ShoppingView[]> {
  return (await repository.listRuns(tx, LIST_LIMIT)).map(toView);
}

export async function getShopping(tx: Tx, id: string): Promise<ShoppingDetail> {
  const row = await repository.findRun(tx, id);
  if (row === undefined) {
    throw errors.notFound();
  }
  const watches = (await listPriceWatches(tx, id)).map(
    ({ productKey, automationId, isActive }) => ({
      productKey,
      automationId,
      isActive,
    }),
  );
  return { ...toView(row), watches };
}

/** The watch for a compared product: its priced store pages in the lowest price's currency. */
function priceWatchFor(
  product: ComparedProduct,
  shoppingRunId: string,
): PriceWatchAction | undefined {
  const { key: productKey, name, lowestPrice, listings } = product;
  if (lowestPrice === null) return undefined;
  const { amount, currency } = lowestPrice;
  const pages = listings
    .filter(({ price, url }) => price?.currency === currency && url.startsWith("https://"))
    .slice(0, MAX_WATCHED_PAGES)
    .map(({ url, name: pageName }) => ({ url, name: pageName }));
  if (pages.length === 0) return undefined;
  const price = { amount, currency };
  return { type: "price_watch", product: name, pages, price, shoppingRunId, productKey };
}

/**
 * Watches a product's price from a finished comparison (SHOP-6, ADR-078) and returns the price-watch
 * automation's id; watching it again returns the same automation. Only products with a checked
 * price can be watched.
 */
export async function watchProductPrice(
  tx: Tx,
  input: { userId: string; id: string; productKey: string; now: Date },
): Promise<string> {
  const { userId, id, productKey, now } = input;
  const { report } = await getShopping(tx, id);
  const product = report?.products.find(({ key }) => key === productKey);
  if (product === undefined) {
    throw errors.notFound();
  }
  const action = priceWatchFor(product, id);
  if (action === undefined) {
    throw errors.conflict("no_price", "No store page stated a price for this product.");
  }
  return await watchPrice(tx, { userId, action, now });
}

/** Cancels a run that has not ended; asking again after it ended is a conflict. */
export async function cancelShopping(tx: Tx, id: string): Promise<void> {
  if (await repository.requestCancel(tx, id)) {
    return;
  }
  if ((await repository.findRun(tx, id)) === undefined) {
    throw errors.notFound();
  }
  throw errors.conflict("shopping_ended", "This shopping research has already ended.");
}

/** Marks a run failed when no attempt will continue it; a run that already ended is left as it is. */
export async function failUnfinishedShopping(tx: Tx, id: string): Promise<void> {
  await repository.failUnfinished(tx, id, "retries_exhausted");
}
