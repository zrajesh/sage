/**
 * GitHub webhook signatures (PRD GH-3; architecture 06: webhooks use signatures instead of origin
 * checks). GitHub signs the raw request body with HMAC-SHA256 and the webhook secret and sends
 * "sha256=<hex>" in X-Hub-Signature-256. Public: signWebhookBody, isValidWebhookSignature.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

const PREFIX = "sha256=";
const HEX_DIGEST = /^[0-9a-f]{64}$/;

export function signWebhookBody(secret: string, body: string): string {
  return `${PREFIX}${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;
}

/** Constant-time comparison; a missing, malformed or empty-secret signature is never valid. */
export function isValidWebhookSignature(input: {
  secret: string;
  body: string;
  signature: string | null;
}): boolean {
  const { secret, body, signature } = input;
  if (secret.length === 0 || !(signature?.startsWith(PREFIX) ?? false)) {
    return false;
  }
  const given = (signature ?? "").slice(PREFIX.length);
  if (!HEX_DIGEST.test(given)) {
    return false;
  }
  const expected = signWebhookBody(secret, body).slice(PREFIX.length);
  return timingSafeEqual(Buffer.from(given, "hex"), Buffer.from(expected, "hex"));
}
