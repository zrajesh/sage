/**
 * Suggestion API calls from the browser, with validated responses (design 04 sections 3 and 21).
 * Public: fetchOpenSuggestions, fetchMutedSuggestions, decide, fetchAutonomy, saveAutonomy.
 */
import {
  autonomySchema,
  suggestionDecisionResultSchema,
  suggestionListSchema,
  type AutonomyLevel,
  type SuggestionDecision,
  type SuggestionDecisionResult,
  type SuggestionList,
} from "@/contracts/suggestions";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

const BASE = "/api/v1/suggestions";

export async function fetchOpenSuggestions(): Promise<LoadResult<SuggestionList>> {
  return await loadJson(BASE, suggestionListSchema);
}

export async function fetchMutedSuggestions(): Promise<LoadResult<SuggestionList>> {
  return await loadJson(`${BASE}?status=muted`, suggestionListSchema);
}

async function patch(url: string, body: unknown): Promise<unknown> {
  const response = await apiFetch(url, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => undefined);
  if (response?.ok !== true) return undefined;
  return await response.json().catch(() => undefined);
}

/** Accept, dismiss, mute or unmute. Undefined when it failed or the suggestion had changed. */
export async function decide(
  id: string,
  action: SuggestionDecision,
): Promise<SuggestionDecisionResult | undefined> {
  const body = await patch(`${BASE}/${encodeURIComponent(id)}`, { action });
  const { success, data } = suggestionDecisionResultSchema.safeParse(body);
  return success ? data : undefined;
}

export async function fetchAutonomy(): Promise<LoadResult<{ autonomy: AutonomyLevel }>> {
  return await loadJson("/api/v1/profile", autonomySchema);
}

export async function saveAutonomy(autonomy: AutonomyLevel): Promise<boolean> {
  return autonomySchema.safeParse(await patch("/api/v1/profile", { autonomy })).success;
}
