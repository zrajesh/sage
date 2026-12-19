/**
 * Loading data for a screen. Responsibility: one result type for every read the screens make, so
 * a failure carries what the error block needs (design 05: plain cause, request ID, Retry). A 429
 * also carries the server's message, which says when to try again (PRD INT, ADR-122).
 * Public: loadJson, resultValue, type LoadResult, type LoadFailure.
 */
import * as z from "zod/mini";
import { apiFetch } from "./api-fetch";

/** `status` is null when Sage could not be reached or answered with something unexpected. */
export type LoadFailure = {
  kind: "failed";
  requestId: string | null;
  status: number | null;
  /** For a 429: the server's owner-facing message, such as "GitHub is limiting requests. …". */
  limitMessage?: string;
};

const limitBodySchema = z.object({
  error: z.object({ message: z.string().check(z.minLength(1), z.maxLength(200)) }),
});

async function limitMessageOf(response: Response): Promise<string | undefined> {
  const body: unknown = await response.json().catch(() => undefined);
  const { success, data } = limitBodySchema.safeParse(body);
  return success ? data.error.message : undefined;
}

export type LoadResult<T> = { kind: "loaded"; value: T } | LoadFailure;

/** GETs the URL and validates the JSON body; never throws. */
export async function loadJson<T>(url: string, schema: z.ZodMiniType<T>): Promise<LoadResult<T>> {
  const response = await apiFetch(url, { cache: "no-store" }).catch(() => undefined);
  if (response === undefined) {
    return { kind: "failed", requestId: null, status: null };
  }
  const { headers, ok, status } = response;
  const requestId = headers.get("x-request-id");
  if (!ok) {
    const limitMessage = status === 429 ? await limitMessageOf(response) : undefined;
    const failure: LoadFailure = { kind: "failed", requestId, status };
    return limitMessage === undefined ? failure : { ...failure, limitMessage };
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
