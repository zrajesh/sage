/**
 * Web sign-in flow built on the access service: OAuth start and callback, test-only sign-in,
 * cookie handling and the per-request session check.
 * Public: beginGithubSignIn, finishGithubSignIn, testSignIn, requireSession, signOut,
 * returnCookies, returnPathOf, clearSessionCookie.
 */
import { RETURN_PATHS, type ReturnTarget } from "@/contracts/reauth";
import type { Config } from "@/server/platform/config/config";
import {
  cookieName,
  clearCookie,
  readCookie,
  serializeCookie,
} from "@/server/platform/http/cookies";
import { errors } from "@/server/platform/http/api-error";
import type { Db } from "@/server/platform/db/tx";
import { uuidv7 } from "@/server/platform/db/ids";
import type { GithubProvider } from "@/server/platform/github/types";
import { pkceChallengeOf, PKCE_METHOD } from "@/server/platform/oauth/pkce";
import {
  OAUTH_STATE_TTL_MS,
  createOAuthState,
  pkceVerifierFor,
  verifyOAuthState,
} from "./oauth-state";
import {
  type GithubIdentity,
  type ResolvedSession,
  resolveSession,
  revokeSession,
  signInWithGithub,
} from "./service";

type WebConfig = Pick<
  Config,
  "appUrl" | "authSecret" | "allowedGithubId" | "environment" | "isTestSignInEnabled"
> & { githubClientId?: string | undefined };

const SESSION_COOKIE = "sage_session";
const STATE_COOKIE = "sage_oauth_state";
const RETURN_COOKIE = "sage_return";

function isReturnTarget(value: string | null | undefined): value is ReturnTarget {
  return value !== null && value !== undefined && Object.hasOwn(RETURN_PATHS, value);
}

/** The cookie that remembers an allowlisted return target for the sign-in now starting. */
export function returnCookies(config: WebConfig, request: Request): string[] {
  const target = new URL(request.url).searchParams.get("return");
  if (!isReturnTarget(target)) return [];
  const secure = isSecure(config);
  return [
    serializeCookie(cookieName(RETURN_COOKIE, secure), target, {
      secure,
      maxAgeSeconds: OAUTH_STATE_TTL_MS / 1000,
    }),
  ];
}

/** The path a finished sign-in goes to ("/" unless an allowlisted target was set), and the clearing cookie. */
export function returnPathOf(
  config: WebConfig,
  request: Request,
): { path: string; cookies: string[] } {
  const secure = isSecure(config);
  const name = cookieName(RETURN_COOKIE, secure);
  const target = readCookie(request, name);
  if (!isReturnTarget(target)) return { path: "/", cookies: [] };
  return { path: RETURN_PATHS[target], cookies: [clearCookie(name, secure)] };
}

function isSecure(config: WebConfig): boolean {
  return config.appUrl.startsWith("https://");
}

function secretOf(config: WebConfig): string {
  const { authSecret } = config;
  if (authSecret === undefined) {
    throw errors.unavailable();
  }
  return authSecret;
}

/** Makes the configured owner identity eligible; the allowlist table is the single source checked. */
async function syncAllowlist(sql: Db, config: WebConfig, identity: GithubIdentity): Promise<void> {
  if (config.allowedGithubId === identity.id) {
    await sql`insert into allowed_identities (id, provider, external_id)
      values (${uuidv7()}, 'github', ${identity.id}) on conflict do nothing`;
  }
}

function sessionCookie(config: WebConfig, token: string, expiresAt: Date): string {
  return serializeCookie(cookieName(SESSION_COOKIE, isSecure(config)), token, {
    secure: isSecure(config),
    expires: expiresAt,
  });
}

/** Where the browser goes to authorise. With the simulator, straight back to our own callback. */
export function beginGithubSignIn(
  config: WebConfig,
  now: Date,
): { location: string; cookie: string } {
  const state = createOAuthState(secretOf(config), now);
  const cookie = serializeCookie(cookieName(STATE_COOKIE, isSecure(config)), state, {
    secure: isSecure(config),
    maxAgeSeconds: OAUTH_STATE_TTL_MS / 1000,
  });
  const callback = new URL("/api/v1/auth/github/callback", config.appUrl);
  const { githubClientId } = config;
  if (githubClientId !== undefined) {
    // Real GitHub: the browser authorises there and comes back with a one-time code.
    const authorize = new URL("https://github.com/login/oauth/authorize");
    authorize.searchParams.set("client_id", githubClientId);
    authorize.searchParams.set("redirect_uri", callback.toString());
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("scope", "read:user");
    const codeChallenge = pkceChallengeOf(pkceVerifierFor(secretOf(config), state));
    authorize.searchParams.set("code_challenge", codeChallenge);
    authorize.searchParams.set("code_challenge_method", PKCE_METHOD);
    return { location: authorize.toString(), cookie };
  }
  callback.searchParams.set("state", state);
  callback.searchParams.set("code", "code-sim-owner");
  return { location: callback.toString(), cookie };
}

export async function finishGithubSignIn(input: {
  sql: Db;
  config: WebConfig;
  github: GithubProvider;
  request: Request;
  now: Date;
}): Promise<{ cookies: string[] }> {
  const { sql, config, github, request, now } = input;
  const { url, headers } = request;
  const params = new URL(url).searchParams;
  const secure = isSecure(config);
  const state = params.get("state");
  const stateOk = verifyOAuthState({
    secret: secretOf(config),
    fromQuery: state,
    fromCookie: readCookie(request, cookieName(STATE_COOKIE, secure)),
    now,
  });
  const code = params.get("code");
  if (!stateOk || state === null || code === null) {
    throw errors.forbidden();
  }
  const codeVerifier = pkceVerifierFor(secretOf(config), state);
  const identity = await github.exchangeCode({ code, codeVerifier });
  await syncAllowlist(sql, config, identity);
  const session = await signInWithGithub(sql, {
    identity,
    userAgent: headers.get("user-agent"),
    now,
  });
  const { token, expiresAt } = session;
  return {
    cookies: [
      sessionCookie(config, token, expiresAt),
      clearCookie(cookieName(STATE_COOKIE, secure), secure),
    ],
  };
}

/** Automated tests only: signs in the synthetic owner. Absent (404) unless explicitly enabled. */
export async function testSignIn(input: {
  sql: Db;
  config: WebConfig;
  request: Request;
  now: Date;
}): Promise<{ cookies: string[] }> {
  const { sql, config, request, now } = input;
  const { headers } = request;
  const { isTestSignInEnabled, allowedGithubId } = config;
  if (!isTestSignInEnabled) {
    throw errors.notFound();
  }
  const identity = { id: allowedGithubId ?? "1001", login: "sim-owner" };
  await syncAllowlist(sql, config, identity);
  const session = await signInWithGithub(sql, {
    identity,
    userAgent: headers.get("user-agent"),
    now,
  });
  const { token, expiresAt } = session;
  return { cookies: [sessionCookie(config, token, expiresAt)] };
}

/** The signed-in owner for this request, or a 401. */
export async function requireSession(input: {
  sql: Db;
  config: WebConfig;
  request: Request;
  now: Date;
}): Promise<ResolvedSession> {
  const { sql, config, request, now } = input;
  const token = readCookie(request, cookieName(SESSION_COOKIE, isSecure(config)));
  const session = token === undefined ? undefined : await resolveSession(sql, { token, now });
  if (session === undefined) {
    throw errors.unauthenticated();
  }
  return session;
}

/**
 * Ends this browser's session. Signing out is idempotent: without a live session (it expired, was
 * revoked, or the account was just deleted) there is nothing to revoke, and the cookie is still cleared.
 */
export async function signOut(input: {
  sql: Db;
  config: WebConfig;
  request: Request;
  now: Date;
}): Promise<{ cookies: string[] }> {
  const { sql, config, request, now } = input;
  const secure = isSecure(config);
  const token = readCookie(request, cookieName(SESSION_COOKIE, secure));
  const session = token === undefined ? undefined : await resolveSession(sql, { token, now });
  if (session !== undefined) {
    const { userId, sessionId } = session;
    await revokeSession(sql, { userId, sessionId, now });
  }
  return { cookies: [clearCookie(cookieName(SESSION_COOKIE, secure), secure)] };
}

/** The cookie that removes the session from this browser (after the account itself is deleted). */
export function clearSessionCookie(config: WebConfig): string {
  const secure = isSecure(config);
  return clearCookie(cookieName(SESSION_COOKIE, secure), secure);
}
