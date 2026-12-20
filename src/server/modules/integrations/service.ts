/**
 * Integration framework (PRD INT; architecture 06 section 5; ADR-056). Responsibility: connect an
 * account through the provider's consent screen, list accounts with scopes and health, disconnect
 * (revoke at the provider, then delete the stored credentials) and tell the tool executor which
 * sources are usable (ACT-4). Credentials are sealed before they reach the database and are never
 * returned. Account deletion revokes every grant first (revokeAllAtProviders). Public:
 * listIntegrations, beginConnect, connectAccount, disconnectIntegration, revokeAllAtProviders,
 * isSourceEnabled, hasGrantedScope, integrationHistory; getAccessToken and checkIntegrationHealth come from
 * access-token.ts.
 */
import {
  INTEGRATION_SOURCE_VALUES,
  type DisconnectResult,
  type IntegrationHistoryEntry,
  type IntegrationProviderId,
  type IntegrationSource,
  type IntegrationSummary,
} from "@/contracts/integrations";
import { createOAuthState, pkceVerifierFor } from "@/server/modules/access/service";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { pkceChallengeOf } from "@/server/platform/oauth/pkce";
import { REQUESTED_SCOPES, type IntegrationOAuth } from "@/server/platform/oauth/types";
import { errors } from "@/server/platform/http/api-error";
import { openTokens, sealTokens, withDeadline, type IntegrationDeps } from "./access-token";
import { INTEGRATION_CATALOG, SOURCE_REQUIREMENTS, sourcesOf, TOOL_CATALOG } from "./catalog";
import {
  deleteAccount,
  findAccount,
  listAccounts,
  readCredential,
  listHistory,
  recordAudit,
  saveAccount,
  saveCredential,
  type AccountRow,
} from "./repository";

export {
  checkIntegrationHealth,
  getAccessToken,
  integrationAccess,
  markFailure,
  type AccessResult,
  type IntegrationDeps,
} from "./access-token";

function isUsable(account: AccountRow | undefined, source: IntegrationSource): boolean {
  if (account === undefined) {
    return false;
  }
  const { status, scopes } = account;
  return status === "active" && scopes.includes(SOURCE_REQUIREMENTS[source].scope);
}

function summaryOf(
  entry: { provider: IntegrationProviderId; name: string },
  account: AccountRow | undefined,
): IntegrationSummary {
  const { provider, name } = entry;
  const sources = sourcesOf(provider).map((id) => ({
    id,
    label: SOURCE_REQUIREMENTS[id].label,
    isAvailable: isUsable(account, id),
  }));
  if (account === undefined) {
    const empty = { accountLabel: null, scopes: [], connectedAt: null, lastCheckedAt: null };
    return { provider, name, status: "not_connected", lastErrorCode: null, sources, ...empty };
  }
  const { accountLabel, scopes, status, lastErrorCode, lastCheckedAt, connectedAt } = account;
  return {
    provider,
    name,
    status: status === "active" ? "connected" : "needs_reconnect",
    accountLabel,
    scopes,
    connectedAt: connectedAt.toISOString(),
    lastCheckedAt: lastCheckedAt?.toISOString() ?? null,
    lastErrorCode,
    sources,
  };
}

/** Every provider in the catalog, connected or not. Never includes credentials. */
/** The owner-facing name of an integration tool (for example "Send mail"), if it is one. */
export function integrationToolLabel(toolId: string): string | undefined {
  return Object.values(TOOL_CATALOG)
    .flat()
    .find(({ id }) => id === toolId)?.label;
}

export async function listIntegrations(tx: Tx): Promise<IntegrationSummary[]> {
  const accounts = await listAccounts(tx);
  return INTEGRATION_CATALOG.map((entry) =>
    summaryOf(
      entry,
      accounts.find(({ provider }) => provider === entry.provider),
    ),
  );
}

/** Where to send the browser to consent, and the signed state its callback must bring back. */
export function beginConnect(input: {
  oauth: IntegrationOAuth;
  stateSecret: string;
  redirectUri: string;
  now: Date;
}): { location: string; state: string } {
  const { oauth, stateSecret, redirectUri, now } = input;
  const state = createOAuthState(stateSecret, now);
  const scopes = REQUESTED_SCOPES[oauth.provider];
  const codeChallenge = pkceChallengeOf(pkceVerifierFor(stateSecret, state));
  return {
    location: oauth.authorizationUrl({ state, redirectUri, scopes, codeChallenge }),
    state,
  };
}

/**
 * Exchanges the consent code with its PKCE verifier (outside any transaction), then stores the
 * account and its sealed tokens in one transaction. Throws ProviderError "denied" for a refused
 * code or verifier.
 */
export async function connectAccount(
  deps: IntegrationDeps & { code: string; redirectUri: string; codeVerifier: string },
): Promise<IntegrationSummary> {
  const { db, userId, oauth, keyring, now, code, redirectUri, codeVerifier } = deps;
  const { provider } = oauth;
  const grant = await withDeadline(oauth.exchangeCode({ code, redirectUri, codeVerifier, now }));
  const { account, scopes, tokens } = grant;
  const { externalId, label } = account;
  return await withOwner(db, userId, async (tx) => {
    const accountId = await saveAccount(tx, {
      userId,
      provider,
      externalId,
      label,
      scopes,
      now,
    });
    const credentialId = uuidv7();
    const { sealed, expiresAt } = sealTokens(keyring, credentialId, tokens);
    await saveCredential(tx, { id: credentialId, userId, accountId, sealed, expiresAt });
    await recordAudit(tx, {
      userId,
      actor: "owner",
      action: "integration.connected",
      provider,
      details: { scopes },
    });
    const entry = INTEGRATION_CATALOG.find((item) => item.provider === provider);
    return summaryOf(entry ?? { provider, name: provider }, await findAccount(tx, provider));
  });
}

/** Revokes the grant at the provider; any failure there is reported, never blocks the deletion. */
async function revokeAtProvider(deps: IntegrationDeps, accountId: string): Promise<boolean> {
  const { db, userId, oauth, keyring } = deps;
  const credential = await withOwner(db, userId, (tx) => readCredential(tx, accountId));
  if (credential === undefined) {
    return false;
  }
  try {
    const { refreshToken, accessToken } = openTokens(keyring, credential);
    await withDeadline(oauth.revoke(refreshToken ?? accessToken));
    return true;
  } catch {
    return false;
  }
}

/**
 * Disconnect (architecture 06: revoke at the provider, then delete). The account and its
 * credentials are deleted even when the provider cannot be reached; the result says so, so the
 * owner can revoke there by hand. Throws not found when the provider is not connected.
 */
export async function disconnectIntegration(deps: IntegrationDeps): Promise<DisconnectResult> {
  const { db, userId, oauth } = deps;
  const { provider } = oauth;
  const account = await withOwner(db, userId, (tx) => findAccount(tx, provider));
  if (account === undefined) {
    throw errors.notFound();
  }
  const isRevokedAtProvider = await revokeAtProvider(deps, account.id);
  await withOwner(db, userId, async (tx) => {
    await deleteAccount(tx, account.id);
    await recordAudit(tx, {
      userId,
      actor: "owner",
      action: "integration.disconnected",
      provider,
      details: { isRevokedAtProvider },
    });
  });
  return { provider, isRevokedAtProvider };
}

/**
 * Before the account is deleted (architecture 06 section 5: revoke at the provider, then delete),
 * revokes the grant of every connected integration, all at once and each within its deadline.
 * Best effort, like disconnect: returns the providers that could not be revoked, so the deletion
 * can go ahead and say where the owner should revoke by hand.
 */
export async function revokeAllAtProviders(
  deps: Omit<IntegrationDeps, "oauth"> & {
    oauthFor: (provider: IntegrationProviderId) => IntegrationOAuth;
  },
): Promise<IntegrationProviderId[]> {
  const { db, userId, oauthFor } = deps;
  const accounts = await withOwner(db, userId, (tx) => listAccounts(tx));
  const results = await Promise.all(
    accounts.map(async ({ id, provider }) => {
      try {
        return (await revokeAtProvider({ ...deps, oauth: oauthFor(provider) }, id))
          ? []
          : [provider];
      } catch {
        // A provider without an adapter here cannot be revoked; the deletion still goes ahead.
        return [provider];
      }
    }),
  );
  return results.flat();
}

/** ACT-4: a source is readable only while its provider is connected, healthy and granted its scope. */
export async function isSourceEnabled(tx: Tx, source: string): Promise<boolean> {
  const known = INTEGRATION_SOURCE_VALUES.find((id) => id === source);
  if (known === undefined) {
    return false;
  }
  return isUsable(await findAccount(tx, SOURCE_REQUIREMENTS[known].provider), known);
}

/** Whether the provider is connected, active and granted `scope` (for example "gmail.send"). */
export async function hasGrantedScope(
  tx: Tx,
  grant: { provider: IntegrationProviderId; scope: string },
): Promise<boolean> {
  const { provider, scope } = grant;
  const account = await findAccount(tx, provider);
  if (account === undefined) {
    return false;
  }
  const { status, scopes } = account;
  return status === "active" && scopes.includes(scope);
}

const HISTORY_LIMIT = 20;

/** The newest events of a provider and of its tools, for the Manage sheet (PRD INT history). */
export async function integrationHistory(
  tx: Tx,
  provider: IntegrationProviderId,
): Promise<IntegrationHistoryEntry[]> {
  const toolIds = TOOL_CATALOG[provider].map(({ id }) => id);
  const rows = await listHistory(tx, { provider, toolIds, limit: HISTORY_LIMIT });
  return rows.map(({ at, ...rest }) => ({ ...rest, at: at.toISOString() }));
}
