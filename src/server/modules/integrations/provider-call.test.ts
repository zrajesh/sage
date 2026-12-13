import { describe, expect, it, vi } from "vitest";
import { ProviderError, RateLimitError } from "@/server/platform/errors";
import { ApiError } from "@/server/platform/http/api-error";
import { callProvider, rateLimitMessage } from "./provider-call";

const MESSAGES = { service: "GitHub", reconnect: "Connect GitHub again to use it." };

async function failureOf(call: Promise<unknown>): Promise<ApiError> {
  try {
    await call;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("expected a failure");
}

describe("callProvider", () => {
  it("answers a provider rate limit with 429, Retry-After and when to try again", async () => {
    const onRevoked = vi.fn(() => Promise.resolve());
    const call = Promise.reject(new RateLimitError("provider text", 900));
    const error = await failureOf(callProvider(call, MESSAGES, onRevoked));
    expect(error).toMatchObject({
      status: 429,
      code: "rate_limited",
      retryAfterSeconds: 900,
      message: "GitHub is limiting requests. Try again in 15 minutes.",
    });
    // A rate limit is not a revoked grant: the connection stays as it is.
    expect(onRevoked).not.toHaveBeenCalled();
  });

  it("never echoes the provider's own text", async () => {
    const call = Promise.reject(new ProviderError("boom", "secret provider detail", true));
    const { message, status } = await failureOf(callProvider(call, MESSAGES));
    expect(message).not.toContain("secret provider detail");
    expect(status).toBe(503);
  });
});

describe("rateLimitMessage", () => {
  it("rounds up to whole minutes, at least one", () => {
    expect(rateLimitMessage("Gmail", 1)).toBe("Gmail is limiting requests. Try again in a minute.");
    expect(rateLimitMessage("Gmail", 61)).toBe(
      "Gmail is limiting requests. Try again in 2 minutes.",
    );
  });
});
