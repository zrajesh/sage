/**
 * Profile API calls for Settings (ACC-4), with validated responses.
 * Public: fetchOwnerProfile, saveOwnerProfile, type SaveOutcome.
 */
import {
  ownerProfileSchema,
  type OwnerProfile,
  type UpdateOwnerProfileBody,
} from "@/contracts/profile";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";
import * as z from "zod/mini";

const URL = "/api/v1/settings/profile";

export type SaveOutcome =
  | { kind: "saved"; profile: OwnerProfile }
  | { kind: "invalid"; message: string }
  | { kind: "failed" };

const errorSchema = z.object({ error: z.object({ message: z.string() }) });

export async function fetchOwnerProfile(): Promise<LoadResult<OwnerProfile>> {
  return await loadJson(URL, ownerProfileSchema);
}

export async function saveOwnerProfile(body: UpdateOwnerProfileBody): Promise<SaveOutcome> {
  const response = await apiFetch(URL, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => undefined);
  if (response === undefined) return { kind: "failed" };
  const { ok, status } = response;
  const json: unknown = await response.json().catch(() => undefined);
  if (ok) {
    const { success, data } = ownerProfileSchema.safeParse(json);
    return success ? { kind: "saved", profile: data } : { kind: "failed" };
  }
  const { success, data } = errorSchema.safeParse(json);
  return status === 400 && success
    ? { kind: "invalid", message: data.error.message }
    : { kind: "failed" };
}
