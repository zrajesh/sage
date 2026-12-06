/**
 * Briefing reads and generation for Home (BRF-1 to BRF-4). Public: fetchLatestBriefing,
 * generateBriefing, type LatestBriefing.
 */
import { latestBriefingSchema, type BriefingKind } from "@/contracts/briefings";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

export type LatestBriefing = ReturnType<typeof latestBriefingSchema.parse>;

export async function fetchLatestBriefing(kind: BriefingKind): Promise<LoadResult<LatestBriefing>> {
  return await loadJson(`/api/v1/briefings?kind=${kind}`, latestBriefingSchema);
}

/** Generates the current briefing; the status says why it failed (429: too many today). */
export async function generateBriefing(
  kind: BriefingKind,
): Promise<{ ok: true } | { ok: false; status: number | null }> {
  const response = await apiFetch("/api/v1/briefings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind }),
  }).catch(() => undefined);
  if (response === undefined) {
    return { ok: false, status: null };
  }
  const { ok, status } = response;
  return ok ? { ok: true } : { ok: false, status };
}
