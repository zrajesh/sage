/**
 * Integration API calls from the browser, with validated responses (design 04 section 16).
 * Public: fetchIntegrations, connectUrl, checkHealth, disconnect.
 */
import {
  disconnectResultSchema,
  integrationListSchema,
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
