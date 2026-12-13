import { describe, expect, it } from "vitest";
import { RateLimitError } from "../errors";
import { MAX_RETRY_AFTER_SECONDS, rateLimitFrom } from "./provider-rate-limit";

const NOW = new Date("2026-12-13T12:00:00Z");
const nowSeconds = NOW.getTime() / 1000;

function answer(status: number, headers: Record<string, string> = {}) {
  const lower = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  return { status, header: (name: string) => lower.get(name.toLowerCase()) ?? null };
}

const secondsOf = (error: RateLimitError | undefined) => error?.retryAfterSeconds;

describe("rateLimitFrom", () => {
  it("reads Retry-After seconds on a 429", () => {
    const error = rateLimitFrom(answer(429, { "Retry-After": "120" }), NOW);
    expect(error).toBeInstanceOf(RateLimitError);
    expect(error).toMatchObject({
      code: "rate_limited",
      isRetryable: true,
      retryAfterSeconds: 120,
    });
  });

  it("reads Retry-After as an HTTP date", () => {
    const at = new Date(NOW.getTime() + 90_000).toUTCString();
    expect(secondsOf(rateLimitFrom(answer(429, { "retry-after": at }), NOW))).toBe(90);
  });

  it("reads GitHub's reset header when the quota is used up", () => {
    const headers = {
      "x-ratelimit-remaining": "0",
      "x-ratelimit-reset": String(nowSeconds + 600),
    };
    expect(secondsOf(rateLimitFrom(answer(403, headers), NOW))).toBe(600);
  });

  it("prefers Retry-After over the reset header", () => {
    const headers = {
      "retry-after": "30",
      "x-ratelimit-remaining": "0",
      "x-ratelimit-reset": String(nowSeconds + 600),
    };
    expect(secondsOf(rateLimitFrom(answer(403, headers), NOW))).toBe(30);
  });

  it("assumes a minute for a bare 429", () => {
    expect(secondsOf(rateLimitFrom(answer(429), NOW))).toBe(60);
  });

  it("treats a 403 without rate-limit headers as a refusal, not a limit", () => {
    expect(rateLimitFrom(answer(403), NOW)).toBeUndefined();
    const remaining = { "x-ratelimit-remaining": "12", "x-ratelimit-reset": "1" };
    expect(rateLimitFrom(answer(403, remaining), NOW)).toBeUndefined();
  });

  it("ignores other statuses", () => {
    for (const status of [200, 401, 404, 500, 503]) {
      expect(rateLimitFrom(answer(status, { "retry-after": "5" }), NOW)).toBeUndefined();
    }
  });

  it("keeps the wait between one second and a day", () => {
    const past = new Date(NOW.getTime() - 60_000).toUTCString();
    expect(secondsOf(rateLimitFrom(answer(429, { "retry-after": past }), NOW))).toBe(1);
    const far = rateLimitFrom(answer(429, { "retry-after": "9999999" }), NOW);
    expect(secondsOf(far)).toBe(MAX_RETRY_AFTER_SECONDS);
  });

  it("falls back to a minute on an unreadable Retry-After", () => {
    expect(secondsOf(rateLimitFrom(answer(429, { "retry-after": "soon" }), NOW))).toBe(60);
  });
});
