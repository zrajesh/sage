/**
 * Browser sites and tool switches API for the interface (ADV-3, ADV-4, TSK-6; ADR-087, ADR-088,
 * ADR-130). Public: fetchBrowserSites, saveBrowserSites, type SaveSitesResult, fetchToolSwitches,
 * saveToolSwitch, SANDBOX_TOOLS_URL, CHAT_TOOLS_URL.
 */
import {
  browserSitesErrorSchema,
  browserSitesSchema,
  toolSwitchListSchema,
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

export const SANDBOX_TOOLS_URL = "/api/v1/settings/tools";
export const CHAT_TOOLS_URL = "/api/v1/settings/chat-tools";

/** One list of tool switches: the sandbox and browser tools, or the chat tools. */
export async function fetchToolSwitches(url: string) {
  return await loadJson(url, toolSwitchListSchema);
}

/** Saves one tool's mode; null when the request failed or the mode is not allowed. */
export async function saveToolSwitch(
  url: string,
  toolId: string,
  mode: ToolPermissionMode,
): Promise<IntegrationTool | null> {
  const response = await apiFetch(`${url}/${encodeURIComponent(toolId)}`, {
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
