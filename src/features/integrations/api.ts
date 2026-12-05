/**
 * Integration API calls from the browser, with validated responses (design 04 section 16).
 * Public: fetchIntegrations, connectUrl, checkHealth, disconnect, fetchRepositories,
 * fetchGithubEvents, saveRepositoryAccess, fetchManage, saveToolMode.
 */
import {
  githubEventListSchema,
  repositoryChoiceSchema,
  repositoryListSchema,
  type RepositoryAccessChoice,
  type RepositoryChoice,
} from "@/contracts/github";
import {
  disconnectResultSchema,
  integrationListSchema,
  integrationManageSchema,
  integrationToolResultSchema,
  type IntegrationTool,
  type ToolPermissionMode,
  type DisconnectResult,
  type IntegrationList,
  type IntegrationProviderId,
} from "@/contracts/integrations";
import { apiFetch } from "@/features/shell/api-fetch";
import { loadJson, type LoadResult } from "@/features/shell/load-result";

const BASE = "/api/v1/integrations";

export async function fetchIntegrations(): Promise<LoadResult<IntegrationList>> {
  return await loadJson(BASE, integrationListSchema);
}

/** Where the browser goes to start consent (a top-level navigation, not a fetch). */
export function connectUrl(provider: IntegrationProviderId): string {
  return `${BASE}/${provider}/connect`;
}

/** Asks Sage to check access now. False when the check could not be made. */
export async function checkHealth(provider: IntegrationProviderId): Promise<boolean> {
  const response = await apiFetch(`${BASE}/${provider}/check`, { method: "POST" }).catch(
    () => undefined,
  );
  return response?.ok === true;
}

/** Revokes at the provider and deletes the credentials; null when the request failed. */
export async function disconnect(
  provider: IntegrationProviderId,
): Promise<DisconnectResult | null> {
  const response = await apiFetch(`${BASE}/${provider}`, { method: "DELETE" }).catch(
    () => undefined,
  );
  if (response?.ok !== true) return null;
  const { success, data } = disconnectResultSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? data : null;
}

const GITHUB = "/api/v1/github";

export async function fetchRepositories() {
  return await loadJson(`${GITHUB}/repositories`, repositoryListSchema);
}

export async function fetchGithubEvents() {
  return await loadJson(`${GITHUB}/events`, githubEventListSchema);
}

/** Saves what Sage may do in one repository; null when the request failed. */
export async function saveRepositoryAccess(
  fullName: string,
  access: RepositoryAccessChoice,
): Promise<RepositoryChoice | null> {
  const response = await apiFetch(`${GITHUB}/repositories`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ fullName, access }),
  }).catch(() => undefined);
  if (response?.ok !== true) return null;
  const { success, data } = repositoryChoiceSchema.safeParse(
    await response.json().catch(() => undefined),
  );
  return success ? data : null;
}

export async function fetchManage(provider: IntegrationProviderId) {
  return await loadJson(`${BASE}/${provider}/manage`, integrationManageSchema);
}

/** Saves one tool's permission; null when the request failed or the mode is not allowed. */
export async function saveToolMode(
  provider: IntegrationProviderId,
  toolId: string,
  mode: ToolPermissionMode,
): Promise<IntegrationTool | null> {
  const url = `${BASE}/${provider}/tools/${encodeURIComponent(toolId)}`;
  const response = await apiFetch(url, {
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
