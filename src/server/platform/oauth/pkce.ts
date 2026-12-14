/**
 * PKCE (RFC 7636) with the S256 method. Responsibility: turn a code verifier into the challenge
 * sent with the consent request, so a stolen authorization code is useless without the verifier
 * that only the server holds (ADR-134). Public: PKCE_METHOD, pkceChallengeOf.
 */
import { createHash } from "node:crypto";

export const PKCE_METHOD = "S256";

/** BASE64URL(SHA256(verifier)) without padding, as RFC 7636 section 4.2 defines for S256. */
export function pkceChallengeOf(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}
