/**
 * Provider rate limits (PRD INT, architecture 07 "External rate limit"; ADR-122). Responsibility:
 * tell a rate-limited provider answer apart from other refusals and say when to try again, for the
 * real GitHub and Google adapters. A 429, or a 403 that carries Retry-After or an exhausted quota
 * with its reset time, is a rate limit; any other answer is not. Retry-After (seconds or an HTTP
 * date) wins over a reset header (Unix seconds); with neither, a minute is assumed.
 * Public: rateLimitFrom(response, now), MAX_RETRY_AFTER_SECONDS.
 */
import { RateLimitError } from "../errors";

/** Waits longer than a day are capped: a provider answer must never park work for longer. */
export const MAX_RETRY_AFTER_SECONDS = 24 * 60 * 60;
const DEFAULT_RETRY_AFTER_SECONDS = 60;

export type ProviderResponse = {
  status: number;
  /** Header lookup, case-insensitive like the Fetch API's Headers.get. */
  header: (name: string) => string | null;
};

const clamp = (seconds: number) =>
  Math.min(MAX_RETRY_AFTER_SECONDS, Math.max(1, Math.ceil(seconds)));

function secondsFromRetryAfter(value: string | null, now: Date): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const at = Date.parse(trimmed);
  return Number.isNaN(at) ? undefined : (at - now.getTime()) / 1000;
}

function secondsFromReset(value: string | null, now: Date): number | undefined {
  if (value === null || !/^\d+$/.test(value.trim())) return undefined;
  return Number(value.trim()) - now.getTime() / 1000;
}

/** The rate limit this answer reports, or undefined when it is not one. */
export function rateLimitFrom(response: ProviderResponse, now: Date): RateLimitError | undefined {
  const { status, header } = response;
  if (status !== 429 && status !== 403) return undefined;
  const retryAfter = secondsFromRetryAfter(header("retry-after"), now);
  const isExhausted = header("x-ratelimit-remaining")?.trim() === "0";
  const reset = isExhausted ? secondsFromReset(header("x-ratelimit-reset"), now) : undefined;
  if (status === 403 && retryAfter === undefined && reset === undefined) return undefined;
  const seconds = retryAfter ?? reset ?? DEFAULT_RETRY_AFTER_SECONDS;
  return new RateLimitError("Provider rate limit", clamp(seconds));
}
