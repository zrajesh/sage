/**
 * Simulated authorization server for GitHub and Google integrations (ADR-056). Deterministic and
 * in memory: code "sim-ok" grants every requested scope, "sim-partial" only the first, anything
 * else is refused. Tokens last one hour; refresh tokens are single use (rotated on every refresh, as
 * GitHub does), so a second refresh with the same token is refused as revoked. Tests drive provider-side events through the returned
 * controls: `revokeAll` (the owner revoked access at the provider) and `setOutage` (provider down).
 * Public: createSimulatedOAuth(provider, requestedScopes), type SimulatedOAuth.
 */
import { ProviderError } from "../errors";
import type { IntegrationOAuth, IntegrationProvider, OAuthGrant, OAuthTokens } from "./types";

const TOKEN_LIFETIME_MS = 60 * 60_000;

const ACCOUNTS: Record<IntegrationProvider, { externalId: string; label: string }> = {
  github: { externalId: "sim-github-7001", label: "sim-owner" },
  google: { externalId: "sim-google-7002", label: "owner@example.test" },
};

export type SimulatedOAuth = IntegrationOAuth & {
  revokeAll(): void;
  setOutage(isDown: boolean): void;
  /** Tokens revoked through `revoke`, for assertions. */
  readonly revokedTokens: readonly string[];
};

function tokensFor(input: {
  provider: IntegrationProvider;
  grant: number;
  serial: number;
  now: Date;
}): OAuthTokens {
  const { provider, grant, serial, now } = input;
  return {
    accessToken: `sim-${provider}-access-${grant}-${serial}`,
    refreshToken: `sim-${provider}-refresh-${grant}-${serial}`,
    expiresAt: new Date(now.getTime() + TOKEN_LIFETIME_MS).toISOString(),
  };
}

/** Marks a live grant's refresh token used; a second use is refused like a revoked grant. */
function spend(used: Set<string>, refreshToken: string, grant: number): number {
  if (used.has(refreshToken)) {
    throw new ProviderError("revoked", "Refresh token already used", false);
  }
  used.add(refreshToken);
  return grant;
}

/** Runs synchronous simulator work as a provider call: a throw becomes a rejection. */
function settle<T>(work: () => T): Promise<T> {
  try {
    return Promise.resolve(work());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

export function createSimulatedOAuth(
  provider: IntegrationProvider,
  requestedScopes: readonly string[],
): SimulatedOAuth {
  const grantOf = new Map<string, number>();
  const revokedGrants = new Set<number>();
  const revokedTokens: string[] = [];
  const usedRefreshTokens = new Set<string>();
  const scopesByCode = new Map<string, readonly string[]>([
    ["sim-ok", requestedScopes],
    ["sim-partial", requestedScopes.slice(0, 1)],
  ]);
  let grantCount = 0;
  let issueCount = 0;
  let isDown = false;

  function issue(grant: number, now: Date): OAuthTokens {
    issueCount += 1;
    const tokens = tokensFor({ provider, grant, serial: issueCount, now });
    const { accessToken, refreshToken = "" } = tokens;
    grantOf.set(accessToken, grant).set(refreshToken, grant);
    return tokens;
  }

  function assertUp(): void {
    if (isDown) {
      throw new ProviderError("unavailable", "Simulated provider outage", true);
    }
  }

  function liveGrant(token: string): number {
    assertUp();
    const grant = grantOf.get(token);
    if (grant === undefined || revokedGrants.has(grant)) {
      throw new ProviderError("revoked", "Grant revoked or unknown", false);
    }
    return grant;
  }

  return {
    provider,
    authorizationUrl: ({ state, redirectUri }) => {
      const callback = new URL(redirectUri);
      callback.searchParams.set("state", state);
      callback.searchParams.set("code", "sim-ok");
      return callback.toString();
    },
    exchangeCode: ({ code, now }) =>
      settle((): OAuthGrant => {
        assertUp();
        const scopes = scopesByCode.get(code);
        if (scopes === undefined) {
          throw new ProviderError("denied", "Authorization code refused", false);
        }
        grantCount += 1;
        return { account: ACCOUNTS[provider], scopes: [...scopes], tokens: issue(grantCount, now) };
      }),
    refresh: ({ refreshToken, now }) =>
      settle(() => issue(spend(usedRefreshTokens, refreshToken, liveGrant(refreshToken)), now)),
    checkAccess: (accessToken) =>
      settle(() => {
        liveGrant(accessToken);
      }),
    revoke: (token) =>
      settle(() => {
        assertUp();
        const grant = grantOf.get(token);
        if (grant !== undefined) {
          revokedGrants.add(grant);
        }
        revokedTokens.push(token);
      }),
    revokeAll: () => {
      for (let grant = 1; grant <= grantCount; grant += 1) {
        revokedGrants.add(grant);
      }
    },
    setOutage: (value) => {
      isDown = value;
    },
    revokedTokens,
  };
}
