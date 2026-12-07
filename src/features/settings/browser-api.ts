/**
 * Browser sites API for the interface (ADV-3, ADR-087). Public: fetchBrowserSites, saveBrowserSites,
 * type SaveSitesResult.
 */
import {
  browserSitesErrorSchema,
  browserSitesSchema,
  type BrowserSites,
} from "@/contracts/browser";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

const URL = "/api/v1/settings/browser";

export type SaveSitesResult =
  | { kind: "saved"; allowedHosts: string[] }
  /** The server refused the list; `message` says why and can be shown as it is. */
  | { kind: "refused"; message: string }
  | { kind: "failed" };

export async function fetchBrowserSites(): Promise<LoadResult<BrowserSites>> {
  return await loadJson(URL, browserSitesSchema);
}

export async function saveBrowserSites(allowedHosts: readonly string[]): Promise<SaveSitesResult> {
  const response = await apiFetch(URL, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ allowedHosts }),
  }).catch(() => undefined);
  if (response === undefined) return { kind: "failed" };
  const body: unknown = await response.json().catch(() => undefined);
  const { ok, status } = response;
  if (ok) {
    const { success, data } = browserSitesSchema.safeParse(body);
    return success ? { kind: "saved", ...data } : { kind: "failed" };
  }
  const { success, data } = browserSitesErrorSchema.safeParse(body);
  if (status === 400 && success) {
    const { message } = data.error;
    return { kind: "refused", message };
  }
  return { kind: "failed" };
}
