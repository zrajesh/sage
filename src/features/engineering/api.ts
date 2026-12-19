/** Engineering API calls from the browser, with validated responses (ENG, ADR-070). */
import * as z from "zod/mini";
import {
  engineeringResultSchema,
  type EngineeringInput,
  type EngineeringResult,
} from "@/contracts/engineering";
import { apiFetch } from "@/features/shell/api-fetch";

/** The checked result, `message` saying why there is none, or nothing when the owner cancelled. */
export type AskOutcome =
  | { kind: "answered"; result: EngineeringResult }
  | { kind: "failed"; message: string }
  | { kind: "cancelled" };

/** Longer than the server's own reading budget, so a stalled request still ends with a message. */
export const ASK_TIMEOUT_MS = 120_000;

const errorSchema = z.object({ error: z.object({ message: z.string() }) });

const MESSAGES: Record<number, string> = {
  404: "Sage cannot see that repository or pull request. Check the number, or choose the repository in Integrations.",
  429: "Too many code questions this hour. Try again later.",
};

/** `signal` is the owner's cancel; the request also gives up after ASK_TIMEOUT_MS. */
export async function askEngineering(
  body: EngineeringInput,
  signal: AbortSignal,
): Promise<AskOutcome> {
  const timeout = new AbortController();
  const timer = setTimeout(() => {
    timeout.abort();
  }, ASK_TIMEOUT_MS);
  const response = await apiFetch("/api/v1/engineering", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, timeout.signal]),
  }).catch(() => undefined);
  const answer: unknown = await response?.json().catch(() => undefined);
  clearTimeout(timer);
  if (signal.aborted) return { kind: "cancelled" };
  if (timeout.signal.aborted) {
    return { kind: "failed", message: "Sage took too long to answer. Try again." };
  }
  if (response === undefined) {
    return { kind: "failed", message: "Could not reach Sage. Check your connection." };
  }
  const { ok, status } = response;
  if (ok) {
    const { success, data } = engineeringResultSchema.safeParse(answer);
    return success
      ? { kind: "answered", result: data }
      : { kind: "failed", message: "Unexpected answer." };
  }
  const known = MESSAGES[status];
  if (known !== undefined) return { kind: "failed", message: known };
  const { success, data } = errorSchema.safeParse(answer);
  return { kind: "failed", message: success ? data.error.message : "Sage could not answer." };
}
