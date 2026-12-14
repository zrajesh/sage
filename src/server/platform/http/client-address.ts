/**
 * The calling client's address for per-client rate limits on public endpoints (ADR-136). The
 * deployment platform sets `x-real-ip` and puts the connecting address first in `x-forwarded-for`;
 * without either (local runs) every caller shares one key. The value only picks a rate-limit
 * bucket, so it is cut to a short, plain form and never trusted for anything else.
 * Public: clientAddress(request).
 */
const MAX_LENGTH = 64;
const ADDRESS = /^[0-9a-fA-F:.]+$/;

export function clientAddress(request: Request): string {
  const { headers } = request;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0];
  const candidate = (headers.get("x-real-ip") ?? forwarded ?? "").trim().slice(0, MAX_LENGTH);
  return ADDRESS.test(candidate) ? candidate.toLowerCase() : "unknown";
}
