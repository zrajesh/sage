/** Research API calls from the browser, with validated responses (design 04, section 13). */
import * as z from "zod/mini";
import {
  researchEstimateSchema,
  researchViewSchema,
  type ResearchDepth,
  type ResearchEstimate,
  type ResearchView,
} from "@/contracts/research";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

export type StartBody = {
  topic: string;
  depth: ResearchDepth;
  monitorWeekly: boolean;
  collectionId?: string;
};

/** `id` is set when the run started; otherwise `message` says why not. */
export type StartOutcome = { kind: "started"; id: string } | { kind: "failed"; message: string };

const startedSchema = z.object({ id: z.uuid() });
const errorSchema = z.object({ error: z.object({ message: z.string() }) });

export async function fetchEstimate(depth: ResearchDepth): Promise<LoadResult<ResearchEstimate>> {
  return await loadJson(`/api/v1/research/estimate?depth=${depth}`, researchEstimateSchema);
}

export async function fetchResearch(id: string): Promise<LoadResult<ResearchView>> {
  return await loadJson(`/api/v1/research/${id}`, researchViewSchema);
}

/** Starts a run; the key makes a repeated submit start one run, not two. */
export async function startResearch(body: StartBody, key: string): Promise<StartOutcome> {
  const response = await apiFetch("/api/v1/research", {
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
    return {
      kind: "failed",
      message: "Too many research runs started this hour. Try again later.",
    };
  }
  const { success, data } = errorSchema.safeParse(answer);
  return { kind: "failed", message: success ? data.error.message : "Could not start research." };
}

/** True when the run is cancelled or had already ended (nothing left to stop). */
export async function cancelResearch(id: string): Promise<boolean> {
  const response = await apiFetch(`/api/v1/research/${id}/cancel`, { method: "POST" }).catch(
    () => undefined,
  );
  if (response === undefined) return false;
  const { ok, status } = response;
  return ok || status === 409;
}
