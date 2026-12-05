/**
 * Provider calls for integration modules (ADR-056). Responsibility: turn an integration's access
 * result into a token, and provider failures into API errors that are safe to show, never echoing
 * provider text. Shared by GitHub, Gmail and Calendar. Public: tokenOrThrow, callProvider.
 */
import { ProviderError } from "@/server/platform/errors";
import { errors } from "@/server/platform/http/api-error";
import type { AccessResult } from "./access-token";

export type ProviderMessages = {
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
    const { reconnect, conflict } = messages;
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
