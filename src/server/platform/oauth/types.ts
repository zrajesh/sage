/**
 * Integration OAuth contract (PRD INT; ADR-056): what the integration framework needs from a
 * provider's authorization server, so business code never touches a vendor SDK.
 * Failures are ProviderError: code "revoked" (the grant is gone: reconnect), "denied" (the code was
 * refused) or a retryable code (try later). Every call has a timeout in the real adapters.
 */
export const INTEGRATION_PROVIDERS = ["github", "google"] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export type OAuthTokens = {
  accessToken: string;
  refreshToken: string | undefined;
  /** ISO time the access token stops working; undefined when it does not expire. */
  expiresAt: string | undefined;
};

export type OAuthGrant = {
  account: { externalId: string; label: string };
  /** The scopes the owner actually granted, which can be fewer than requested. */
  scopes: string[];
  tokens: OAuthTokens;
};

export type IntegrationOAuth = {
  readonly provider: IntegrationProvider;
  /**
   * Where the browser goes to consent. With the simulator, straight back to the callback.
   * `codeChallenge` is the PKCE S256 challenge (pkce.ts); real adapters send it with the method.
   */
  authorizationUrl(input: {
    state: string;
    redirectUri: string;
    scopes: readonly string[];
    codeChallenge: string;
  }): string;
  /** Exchanges the code; `codeVerifier` must be the one the consent's challenge was made from. */
  exchangeCode(input: {
    code: string;
    redirectUri: string;
    codeVerifier: string;
    now: Date;
  }): Promise<OAuthGrant>;
  refresh(input: { refreshToken: string; now: Date }): Promise<OAuthTokens>;
  /** Resolves when the token still works; throws ProviderError "revoked" when it does not. */
  checkAccess(accessToken: string): Promise<void>;
  /** Revokes the grant at the provider. Revoking an already revoked grant succeeds. */
  revoke(token: string): Promise<void>;
};

/**
 * Scopes requested on connect: read-only by default (GH-1); write grants are separate, approved
 * additions (GH-4). Google also asks for "gmail.send" and "calendar.events" so an approved reply or
 * event change can happen (GML, CAL; ADR-058, ADR-059); nothing is sent or changed without
 * approval of the exact action. Real adapters translate these
 * names to the provider's own.
 */
export const REQUESTED_SCOPES: Record<IntegrationProvider, readonly string[]> = {
  github: ["repositories:read", "issues:read", "pull_requests:read", "checks:read"],
  google: ["gmail.readonly", "gmail.send", "calendar.readonly", "calendar.events"],
};
