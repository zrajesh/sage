/**
 * Provider calls for integration modules (ADR-056). Responsibility: turn an integration's access
 * result into a token, and provider failures into API errors that are safe to show, never echoing
 * provider text. A rate limit answers 429 with Retry-After and says when to try again (PRD INT,
 * ADR-122). Shared by GitHub, Gmail and Calendar. Public: tokenOrThrow, callProvider,
 * rateLimitMessage.
 */
import { ProviderError, RateLimitError } from "@/server/platform/errors";
import { ApiError, errors } from "@/server/platform/http/api-error";
import type { AccessResult } from "./access-token";

export type ProviderMessages = {
  /** The service as the owner knows it, for example "GitHub" or "Gmail". */
  service: string;
  /** Shown when the connection no longer works, for example "Connect GitHub again to use it." */
  reconnect: string;
  /** Code and message for a change the provider refused in its current state. */
  conflict?: { code: string; message: string };
};

export async function tokenOrThrow(
  accessToken: () => Promise<AccessResult>,
  messages: ProviderMessages,
): Promise<string> {
  const { status, accessToken: token, reason } = await accessToken();
  if (status === "ok") {
    return token;
  }
  if (reason === "provider_unavailable") {
    throw errors.unavailable();
  }
  throw errors.conflict("integration_unavailable", messages.reconnect);
}

/** "GitHub is limiting requests. Try again in 15 minutes." Whole minutes, at least one. */
export function rateLimitMessage(service: string, retryAfterSeconds: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  const wait = minutes === 1 ? "a minute" : `${String(minutes)} minutes`;
  return `${service} is limiting requests. Try again in ${wait}.`;
}

function rateLimited(service: string, error: RateLimitError): ApiError {
  const { retryAfterSeconds } = error;
  return new ApiError({
    status: 429,
    code: "rate_limited",
    message: rateLimitMessage(service, retryAfterSeconds),
    retryAfterSeconds,
  });
}

/**
 * Awaits a provider call. A "revoked" answer is recorded through `onRevoked` (the integration then
 * needs reconnecting and its tools stop, PRD INT) before the owner is told to connect again.
 */
export async function callProvider<T>(
  call: Promise<T>,
  messages: ProviderMessages,
  onRevoked?: () => Promise<void>,
): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (!(error instanceof ProviderError)) {
      throw error;
    }
    const { reconnect, conflict, service } = messages;
    if (error instanceof RateLimitError) {
      throw rateLimited(service, error);
    }
    if (error.code === "not_found") {
      throw errors.notFound();
    }
    if (error.code === "conflict" && conflict !== undefined) {
      const { code, message } = conflict;
      throw errors.conflict(code, message);
    }
    if (error.code === "revoked") {
      await onRevoked?.();
      throw errors.conflict("integration_unavailable", reconnect);
    }
    throw errors.unavailable();
  }
}
