/**
 * Access tokens and health (PRD INT; ADR-056). Responsibility: hand a working access token to the
 * integration that needs it, refreshing it shortly before it expires, and record what the provider
 * says. Provider calls run outside any transaction, each with a timeout. A revoked grant or
 * credentials that can no longer be opened mark the account "needs_reconnect", which makes its
 * sources (and so its tools) unavailable until the owner reconnects.
 * Health is recorded through the credential that was used (a reconnect replaces it), so a late
 * answer about an old token never marks an account connected again meanwhile.
 * Public: IntegrationDeps, AccessResult, getAccessToken, checkIntegrationHealth, markFailure,
 * integrationAccess.
 */
import type { IntegrationHealth, IntegrationProviderId } from "@/contracts/integrations";
import {
  openSecret,
  sealSecret,
  SecretUnreadableError,
  type Keyring,
} from "@/server/platform/crypto/secret-box";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { ProviderError, ProviderTimeoutError } from "@/server/platform/errors";
import type { IntegrationOAuth, OAuthTokens } from "@/server/platform/oauth/types";
import { setTimeout as sleep } from "node:timers/promises";
import * as z from "zod/mini";
import {
  findAccount,
  markAccount,
  readCredential,
  recordAudit,
  replaceCredentialIf,
  type CredentialRow,
} from "./repository";

export const PROVIDER_TIMEOUT_MS = 10_000;
/** Refresh this long before expiry so a token never expires in the middle of a tool call. */
const REFRESH_MARGIN_MS = 5 * 60_000;
/** How long a request waits for another request's refresh: past the provider deadline. */
const REFRESH_WAIT_MS = 100;
const MAX_REFRESH_WAITS = Math.ceil((PROVIDER_TIMEOUT_MS * 1.5) / REFRESH_WAIT_MS);

export type IntegrationDeps = {
  db: Db;
  userId: string;
  oauth: IntegrationOAuth;
  keyring: Keyring;
  now: Date;
};

export type AccessResult =
  | { status: "ok"; accessToken: string; credentialId: string; reason?: never }
  | {
      status: "unavailable";
      reason: "not_connected" | "needs_reconnect" | "provider_unavailable";
      accessToken?: never;
      credentialId?: never;
    };

const tokensSchema = z.object({
  accessToken: z.string().check(z.minLength(1)),
  refreshToken: z.optional(z.string().check(z.minLength(1))),
  expiresAt: z.optional(z.string()),
});

/** Every provider call gets a deadline (coding standards 6). */
export async function withDeadline<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new ProviderTimeoutError("Integration provider did not answer in time"));
    }, PROVIDER_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export function sealTokens(keyring: Keyring, recordId: string, tokens: OAuthTokens) {
  const { accessToken, refreshToken, expiresAt } = tokens;
  const plaintext = JSON.stringify({ accessToken, refreshToken, expiresAt });
  return {
    sealed: sealSecret(keyring, { recordId, plaintext }),
    expiresAt: expiresAt === undefined ? null : new Date(expiresAt),
  };
}

/** Opens a stored credential. Throws SecretUnreadableError for anything that does not parse. */
export function openTokens(keyring: Keyring, credential: CredentialRow): OAuthTokens {
  const { id, ciphertext, nonce, keyVersion } = credential;
  const plaintext = openSecret(keyring, { recordId: id, ciphertext, nonce, keyVersion });
  const { success, data } = tokensSchema.safeParse(JSON.parse(plaintext));
  if (!success) {
    throw new SecretUnreadableError("Stored credential has an unexpected shape");
  }
  const { accessToken, refreshToken, expiresAt } = data;
  return { accessToken, refreshToken, expiresAt };
}

type FailureCode = "revoked" | "credentials_unreadable" | "expired" | "unavailable";

/**
 * Records a failure of the account holding this credential. "revoked" and unreadable credentials
 * need the owner to reconnect. Nothing is recorded when the credential is gone (disconnected or
 * reconnected meanwhile).
 */
export async function markFailure(
  deps: IntegrationDeps,
  failure: { credentialId: string; errorCode: FailureCode },
): Promise<void> {
  const { db, userId, oauth, now } = deps;
  const { provider } = oauth;
  const { credentialId, errorCode } = failure;
  const status = errorCode === "unavailable" ? "active" : "needs_reconnect";
  await withOwner(db, userId, async (tx) => {
    const isMarked = await markAccount(tx, { credentialId, status, errorCode, now });
    if (isMarked && status === "needs_reconnect") {
      const details = { errorCode };
      await recordAudit(tx, {
        userId,
        actor: "system",
        action: "integration.failed",
        provider,
        details,
      });
    }
  });
}

function failureCode(error: unknown): "revoked" | "unavailable" {
  if (error instanceof ProviderError && !error.isRetryable) {
    return "revoked";
  }
  if (error instanceof ProviderError) {
    return "unavailable";
  }
  throw error;
}

async function storedCredential(deps: IntegrationDeps) {
  const { db, userId, oauth } = deps;
  return await withOwner(db, userId, async (tx) => {
    const account = await findAccount(tx, oauth.provider);
    const credential = account === undefined ? undefined : await readCredential(tx, account.id);
    return { account, credential };
  });
}

/**
 * Serializes refreshes of one account across requests and servers with a session advisory lock on
 * a reserved connection, so no transaction stays open during the provider call. Only the holder
 * keeps a connection: others get undefined, wait briefly and read the stored tokens again, so they
 * never reuse a refresh token a rotating provider has already consumed.
 */
async function tryRefreshLock(
  db: Db,
  accountId: string,
): Promise<(() => Promise<void>) | undefined> {
  const connection = await db.reserve();
  const key = `integration-refresh:${accountId}`;
  try {
    const [row] = await connection<{ isLocked: boolean }[]>`
      select pg_try_advisory_lock(hashtextextended(${key}, 0)) as "isLocked"`;
    if (row?.isLocked !== true) {
      connection.release();
      return undefined;
    }
  } catch (error) {
    connection.release();
    throw error;
  }
  return async () => {
    try {
      await connection`select pg_advisory_unlock(hashtextextended(${key}, 0))`;
    } finally {
      connection.release();
    }
  };
}

async function refreshed(
  deps: IntegrationDeps,
  input: { credential: CredentialRow; tokens: OAuthTokens },
): Promise<AccessResult> {
  const { db, userId, oauth, keyring, now } = deps;
  const { credential, tokens } = input;
  const { id: credentialId } = credential;
  const { refreshToken, expiresAt, accessToken } = tokens;
  const isStillValid = expiresAt !== undefined && new Date(expiresAt) > now;
  if (refreshToken === undefined) {
    await markFailure(deps, { credentialId, errorCode: "expired" });
    return { status: "unavailable", reason: "needs_reconnect" };
  }
  try {
    const next = await withDeadline(oauth.refresh({ refreshToken, now }));
    // Some providers return no new refresh token: keep the one that still works.
    const kept = { ...next, refreshToken: next.refreshToken ?? refreshToken };
    const { id, nonce: previousNonce } = credential;
    const { sealed, expiresAt: nextExpiry } = sealTokens(keyring, id, kept);
    const isStored = await withOwner(db, userId, (tx) =>
      replaceCredentialIf(tx, {
        id,
        previousNonce,
        sealed,
        expiresAt: nextExpiry,
      }),
    );
    // Reconnected meanwhile (the lock covers refreshes only): the new credential is the one to use.
    return isStored
      ? { status: "ok", accessToken: kept.accessToken, credentialId }
      : await currentToken(deps, { isLocked: true, waits: 0 });
  } catch (error) {
    const code = failureCode(error);
    if (code === "unavailable" && isStillValid) {
      return { status: "ok", accessToken, credentialId };
    }
    await markFailure(deps, { credentialId, errorCode: code });
    return code === "revoked"
      ? { status: "unavailable", reason: "needs_reconnect" }
      : { status: "unavailable", reason: "provider_unavailable" };
  }
}

/** A working access token for the provider, or why there is none. Never logs or returns secrets elsewhere. */
export async function getAccessToken(deps: IntegrationDeps): Promise<AccessResult> {
  return await currentToken(deps, { isLocked: false, waits: 0 });
}

type Attempt = { isLocked: boolean; waits: number };

/** Another request holds the refresh lock: wait, then read the tokens it stores. */
async function afterRefreshElsewhere(deps: IntegrationDeps, waits: number): Promise<AccessResult> {
  if (waits >= MAX_REFRESH_WAITS) {
    return { status: "unavailable", reason: "provider_unavailable" };
  }
  await sleep(REFRESH_WAIT_MS);
  return await currentToken(deps, { isLocked: false, waits: waits + 1 });
}

async function currentToken(deps: IntegrationDeps, attempt: Attempt): Promise<AccessResult> {
  const { isLocked, waits } = attempt;
  const { keyring, now } = deps;
  const { account, credential } = await storedCredential(deps);
  if (account === undefined || credential === undefined) {
    return { status: "unavailable", reason: "not_connected" };
  }
  const { status, id: accountId } = account;
  if (status === "needs_reconnect") {
    return { status: "unavailable", reason: "needs_reconnect" };
  }
  let tokens: OAuthTokens;
  try {
    tokens = openTokens(keyring, credential);
  } catch (error) {
    if (!(error instanceof SecretUnreadableError) && !(error instanceof SyntaxError)) {
      throw error;
    }
    await markFailure(deps, { credentialId: credential.id, errorCode: "credentials_unreadable" });
    return { status: "unavailable", reason: "needs_reconnect" };
  }
  const { expiresAt } = credential;
  if (expiresAt === null || expiresAt.getTime() - now.getTime() >= REFRESH_MARGIN_MS) {
    return { status: "ok", accessToken: tokens.accessToken, credentialId: credential.id };
  }
  if (isLocked) {
    return await refreshed(deps, { credential, tokens });
  }
  const release = await tryRefreshLock(deps.db, accountId);
  if (release === undefined) {
    return await afterRefreshElsewhere(deps, waits);
  }
  try {
    // Read again under the lock: a request that held it before may have refreshed already.
    return await currentToken(deps, { isLocked: true, waits });
  } finally {
    await release();
  }
}

/** Asks the provider whether access still works and records the answer as the account's health. */
export async function checkIntegrationHealth(deps: IntegrationDeps): Promise<IntegrationHealth> {
  const { db, userId, oauth, now } = deps;
  const { provider } = oauth;
  const { status, accessToken, credentialId } = await getAccessToken(deps);
  if (status === "ok") {
    try {
      await withDeadline(oauth.checkAccess(accessToken));
      await withOwner(db, userId, (tx) =>
        markAccount(tx, { credentialId, status: "active", errorCode: null, now }),
      );
    } catch (error) {
      await markFailure(deps, { credentialId, errorCode: failureCode(error) });
    }
  }
  return await healthOf(deps, provider);
}

async function healthOf(
  deps: IntegrationDeps,
  provider: IntegrationProviderId,
): Promise<IntegrationHealth> {
  const { db, userId } = deps;
  const account = await withOwner(db, userId, (tx) => findAccount(tx, provider));
  if (account === undefined) {
    return { provider, status: "not_connected", lastErrorCode: null };
  }
  const { status, lastErrorCode } = account;
  return {
    provider,
    status: status === "active" ? "connected" : "needs_reconnect",
    lastErrorCode,
  };
}

/**
 * Token access for a provider module: `accessToken` hands out tokens, and `onRevoked` marks the
 * account whose token the provider just refused (never one connected again since).
 */
export function integrationAccess(deps: IntegrationDeps): {
  accessToken: () => Promise<AccessResult>;
  onRevoked: () => Promise<void>;
} {
  let lastCredentialId: string | undefined;
  return {
    accessToken: async () => {
      const result = await getAccessToken(deps);
      lastCredentialId = result.credentialId ?? lastCredentialId;
      return result;
    },
    onRevoked: async () => {
      if (lastCredentialId !== undefined) {
        await markFailure(deps, { credentialId: lastCredentialId, errorCode: "revoked" });
      }
    },
  };
}
