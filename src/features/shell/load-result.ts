/**
 * Loading data for a screen. Responsibility: one result type for every read the screens make, so
 * a failure carries what the error block needs (design 05: plain cause, request ID, Retry).
 * Public: loadJson, resultValue, type LoadResult, type LoadFailure.
 */
import type { ZodType } from "zod";
import { apiFetch } from "./api-fetch";

/** `status` is null when Sage could not be reached or answered with something unexpected. */
export type LoadFailure = { kind: "failed"; requestId: string | null; status: number | null };

export type LoadResult<T> = { kind: "loaded"; value: T } | LoadFailure;

/** GETs the URL and validates the JSON body; never throws. */
export async function loadJson<T>(url: string, schema: ZodType<T>): Promise<LoadResult<T>> {
  const response = await apiFetch(url, { cache: "no-store" }).catch(() => undefined);
  if (response === undefined) {
    return { kind: "failed", requestId: null, status: null };
  }
  const { headers, ok, status } = response;
  const requestId = headers.get("x-request-id");
  if (!ok) {
    return { kind: "failed", requestId, status };
  }
  const { success, data } = schema.safeParse(await response.json().catch(() => undefined));
  return success ? { kind: "loaded", value: data } : { kind: "failed", requestId, status: null };
}

/** The loaded value, or undefined when loading failed. */
export function resultValue<T>(result: LoadResult<T>): T | undefined {
  if (result.kind !== "loaded") return undefined;
  const { value } = result;
  return value;
}
