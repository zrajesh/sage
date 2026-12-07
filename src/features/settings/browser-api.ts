/**
 * Browser sites and sandbox tool switches API for the interface (ADV-3, ADV-4; ADR-087, ADR-088).
 * Public: fetchBrowserSites, saveBrowserSites, type SaveSitesResult, fetchSandboxTools,
 * saveSandboxToolMode.
 */
import {
  browserSitesErrorSchema,
  browserSitesSchema,
  sandboxToolListSchema,
  type BrowserSites,
} from "@/contracts/browser";
import {
  integrationToolResultSchema,
  type IntegrationTool,
  type ToolPermissionMode,
} from "@/contracts/integrations";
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

const TOOLS_URL = "/api/v1/settings/tools";

export async function fetchSandboxTools() {
  return await loadJson(TOOLS_URL, sandboxToolListSchema);
}

/** Saves one tool's mode; null when the request failed or the mode is not allowed. */
export async function saveSandboxToolMode(
  toolId: string,
  mode: ToolPermissionMode,
): Promise<IntegrationTool | null> {
  const response = await apiFetch(`${TOOLS_URL}/${encodeURIComponent(toolId)}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode }),
  }).catch(() => undefined);
  if (response?.ok !== true) return null;
  const { success, data } = integrationToolResultSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? data.tool : null;
}
