/**
 * Simulated authorization server for GitHub and Google integrations (ADR-056). Deterministic and
 * in memory: code "sim-ok" grants every requested scope, "sim-partial" only the first, anything
 * else is refused. A code issued through `authorizationUrl` ("sim-ok.<challenge>") carries its PKCE
 * challenge, so a callback served by another route bundle can check it, and is used once:
 * exchanging it needs the matching verifier (ADR-134). The bare codes are
 * a shortcut for tests that connect without a browser. Tokens last one hour; refresh tokens are single use (rotated on every refresh, as
 * GitHub does), so a second refresh with the same token is refused as revoked. Tests drive provider-side events through the returned
 * controls: `revokeAll` (the owner revoked access at the provider) and `setOutage` (provider down).
 * Public: createSimulatedOAuth(provider, requestedScopes), type SimulatedOAuth.
 */
import { ProviderError } from "../errors";
import { pkceChallengeOf } from "./pkce";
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

/** The scope key of a code: "sim-ok.<challenge>" and "sim-ok" both grant what "sim-ok" grants. */
function baseCode(code: string): string {
  return code.split(".")[0] ?? code;
}

/** Spends an issued code: throws "denied" when it was used or its verifier does not match. */
function redeem(used: Set<string>, code: string, codeVerifier: string): void {
  const challenge = code.slice(baseCode(code).length + 1);
  if (challenge === "") return;
  const isFresh = !used.has(code);
  used.add(code);
  if (!isFresh || challenge !== pkceChallengeOf(codeVerifier)) {
    throw new ProviderError("denied", "Authorization code or verifier refused", false);
  }
}

/** Consent granted at once: back to the callback with the state and a code carrying the challenge. */
function consentRedirect(input: {
  state: string;
  redirectUri: string;
  codeChallenge: string;
}): string {
  const { state, redirectUri, codeChallenge } = input;
  const callback = new URL(redirectUri);
  callback.searchParams.set("state", state);
  callback.searchParams.set("code", `sim-ok.${codeChallenge}`);
  return callback.toString();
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
  const usedCodes = new Set<string>();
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
    authorizationUrl: consentRedirect,
    exchangeCode: ({ code, codeVerifier, now }) =>
      settle((): OAuthGrant => {
        assertUp();
        const scopes = scopesByCode.get(baseCode(code));
        if (scopes === undefined) {
          throw new ProviderError("denied", "Authorization code refused", false);
        }
        redeem(usedCodes, code, codeVerifier);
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
