/** Engineering API calls from the browser, with validated responses (ENG, ADR-070). */
import { z } from "zod";
import {
  engineeringResultSchema,
  type EngineeringInput,
  type EngineeringResult,
} from "@/contracts/engineering";
import { apiFetch } from "@/features/shell/api-fetch";

/** The checked result, or `message` saying why there is none. */
export type AskOutcome =
  { kind: "answered"; result: EngineeringResult } | { kind: "failed"; message: string };

const errorSchema = z.object({ error: z.object({ message: z.string() }) });

const MESSAGES: Record<number, string> = {
  404: "Sage cannot see that repository or pull request. Check the number, or choose the repository in Integrations.",
  429: "Too many code questions this hour. Try again later.",
};

export async function askEngineering(body: EngineeringInput): Promise<AskOutcome> {
  const response = await apiFetch("/api/v1/engineering", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => undefined);
  if (response === undefined) {
    return { kind: "failed", message: "Could not reach Sage. Check your connection." };
  }
  const { ok, status } = response;
  const answer: unknown = await response.json().catch(() => undefined);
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
