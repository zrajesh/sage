/**
 * Fixed-window rate limiting on the rate_limit_buckets table (no Redis, ADR-005).
 * Public: consumeRateLimit(sql, options). One atomic upsert per call, so concurrent requests
 * are counted exactly. Buckets are keyed by caller and action and hold no personal content.
 */
import type { Sql } from "postgres";
import { errors } from "./api-error";

export type RateLimitOptions = {
  bucket: string;
  limit: number;
  windowSeconds: number;
  now?: Date;
};

export type RateLimitResult = { isAllowed: boolean; retryAfterSeconds: number };

export async function consumeRateLimit(
  sql: Sql,
  options: RateLimitOptions,
): Promise<RateLimitResult> {
  const { bucket, limit, windowSeconds, now = new Date() } = options;
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const rows = await sql<{ count: number }[]>`
    insert into rate_limit_buckets (bucket, window_start, count)
    values (${bucket}, ${windowStart}, 1)
    on conflict (bucket, window_start) do update set count = rate_limit_buckets.count + 1
    returning count`;
  const [row] = rows;
  const count = row?.count ?? 0;
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((windowStart.getTime() + windowMs - now.getTime()) / 1000),
  );
  return { isAllowed: count <= limit, retryAfterSeconds };
}

/** Counts one call against a bucket and throws the shared 429 when the limit is passed. */
export async function enforceRateLimit(sql: Sql, options: RateLimitOptions): Promise<void> {
  const { isAllowed, retryAfterSeconds } = await consumeRateLimit(sql, options);
  if (!isAllowed) {
    throw errors.rateLimited(retryAfterSeconds);
  }
}
