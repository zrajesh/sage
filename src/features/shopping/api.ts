/** Shopping research API calls from the browser, with validated responses (design 04, 13a). */
import * as z from "zod/mini";
import {
  shoppingDetailSchema,
  shoppingEstimateSchema,
  type ShoppingDetail,
  type ShoppingEstimate,
  type StartShoppingInput,
} from "@/contracts/shopping";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

/** `id` is set when the run started; otherwise `message` says why not. */
export type StartOutcome = { kind: "started"; id: string } | { kind: "failed"; message: string };

const startedSchema = z.object({ id: z.uuid() });
const errorSchema = z.object({ error: z.object({ message: z.string() }) });

export async function fetchShoppingEstimate(): Promise<LoadResult<ShoppingEstimate>> {
  return await loadJson("/api/v1/shopping/estimate", shoppingEstimateSchema);
}

export async function fetchShopping(id: string): Promise<LoadResult<ShoppingDetail>> {
  return await loadJson(`/api/v1/shopping/${id}`, shoppingDetailSchema);
}

/** Starts a run; the key makes a repeated submit start one run, not two. */
export async function startShopping(
  body: Partial<StartShoppingInput> & { request: string },
  key: string,
): Promise<StartOutcome> {
  const response = await apiFetch("/api/v1/shopping", {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": key },
    body: JSON.stringify(body),
  }).catch(() => undefined);
  if (response === undefined) {
    return { kind: "failed", message: "Could not reach Sage. Check your connection." };
  }
  const { ok, status } = response;
  const answer: unknown = await response.json().catch(() => undefined);
  if (ok) {
    const { success, data } = startedSchema.safeParse(answer);
    return success
      ? { kind: "started", id: data.id }
      : { kind: "failed", message: "Unexpected answer." };
  }
  if (status === 429) {
    return { kind: "failed", message: "Too many purchases researched this hour. Try again later." };
  }
  const { success, data } = errorSchema.safeParse(answer);
  return { kind: "failed", message: success ? data.error.message : "Could not start research." };
}

/** True when the run is cancelled or had already ended (nothing left to stop). */
export async function cancelShopping(id: string): Promise<boolean> {
  const response = await apiFetch(`/api/v1/shopping/${id}/cancel`, { method: "POST" }).catch(
    () => undefined,
  );
  if (response === undefined) return false;
  const { ok, status } = response;
  return ok || status === 409;
}

/**
 * Watches a compared product's price (SHOP-6); watching it again changes nothing. Answers null when
 * the price is watched, or why it could not be.
 */
export async function watchPrice(id: string, productKey: string): Promise<string | null> {
  const response = await apiFetch(`/api/v1/shopping/${id}/watch`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ productKey }),
  }).catch(() => undefined);
  if (response === undefined) return "Could not reach Sage. Check your connection.";
  if (response.ok) return null;
  const answer: unknown = await response.json().catch(() => undefined);
  const { success, data } = errorSchema.safeParse(answer);
  return success ? data.error.message : "Could not watch this price.";
}
