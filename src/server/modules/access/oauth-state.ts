/**
 * OAuth state: a signed, short-lived value that ties the callback to the browser that started
 * sign-in (login CSRF defence), and the PKCE code verifier derived from it (ADR-134).
 * Public: createOAuthState, verifyOAuthState, pkceVerifierFor.
 * Format: `<nonce>.<expiresAtMs>.<hmac>`; the same value goes in the redirect and in a cookie, and
 * the callback requires both to match and the signature and expiry to hold.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const OAUTH_STATE_TTL_MS = 10 * 60_000;

function sign(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createOAuthState(secret: string, now: Date): string {
  const payload = `${randomBytes(16).toString("base64url")}.${now.getTime() + OAUTH_STATE_TTL_MS}`;
  return `${payload}.${sign(secret, payload)}`;
}

function sameText(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifyOAuthState(input: {
  secret: string;
  fromQuery: string | null;
  fromCookie: string | undefined;
  now: Date;
}): boolean {
  const { secret, fromQuery, fromCookie, now } = input;
  if (fromQuery === null || fromCookie === undefined || !sameText(fromQuery, fromCookie)) {
    return false;
  }
  const [nonce, expires, signature, ...rest] = fromQuery.split(".");
  if (nonce === undefined || expires === undefined || signature === undefined || rest.length > 0) {
    return false;
  }
  const expiresAt = Number(expires);
  return (
    Number.isFinite(expiresAt) &&
    expiresAt > now.getTime() &&
    sameText(signature, sign(secret, `${nonce}.${expires}`))
  );
}

/**
 * The PKCE code verifier for a state: an HMAC of the state under the server secret (43 base64url
 * characters, within RFC 7636's 43 to 128). The state travels in the URL, but the verifier cannot
 * be computed without the secret, so nothing has to be stored between consent and callback.
 */
export function pkceVerifierFor(secret: string, state: string): string {
  return sign(secret, `pkce.${state}`);
}
