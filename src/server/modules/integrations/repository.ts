/**
 * Integration repository (ADR-056). Responsibility: SQL for integration accounts, their sealed
 * credentials and their audit history, inside the caller's owner-scoped transaction.
 * Public: AccountRow, CredentialRow, listAccounts, findAccount, saveAccount, saveCredential,
 * readCredential, replaceCredentialIf, markAccount, deleteAccount, recordAudit.
 */
import type { IntegrationProviderId } from "@/contracts/integrations";
import type { Sealed } from "@/server/platform/crypto/secret-box";
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";

export type AccountRow = {
  id: string;
  provider: IntegrationProviderId;
  accountLabel: string;
  scopes: string[];
  status: "active" | "needs_reconnect";
  lastErrorCode: string | null;
  lastCheckedAt: Date | null;
  connectedAt: Date;
};

export type CredentialRow = Sealed & { id: string; expiresAt: Date | null };

const ACCOUNT_COLUMNS = `id, provider, account_label as "accountLabel", scopes, status,
  last_error_code as "lastErrorCode", last_checked_at as "lastCheckedAt", connected_at as "connectedAt"`;

export async function listAccounts(tx: Tx): Promise<AccountRow[]> {
  return await tx<AccountRow[]>`
    select ${tx.unsafe(ACCOUNT_COLUMNS)} from integration_accounts order by provider`;
}

export async function findAccount(
  tx: Tx,
  provider: IntegrationProviderId,
): Promise<AccountRow | undefined> {
  const rows = await tx<AccountRow[]>`
    select ${tx.unsafe(ACCOUNT_COLUMNS)} from integration_accounts where provider = ${provider}`;
  return rows[0];
}

/** Connecting again replaces the account: new identity, scopes and a clean health record. */
export async function saveAccount(
  tx: Tx,
  input: {
    userId: string;
    provider: IntegrationProviderId;
    externalId: string;
    label: string;
    scopes: readonly string[];
    now: Date;
  },
): Promise<string> {
  const { userId, provider, externalId, label, scopes, now } = input;
  const rows = await tx<{ id: string }[]>`
    insert into integration_accounts
      (id, user_id, provider, external_account_id, account_label, scopes, status, connected_at, last_checked_at)
    values (${uuidv7()}, ${userId}, ${provider}, ${externalId}, ${label}, ${[...scopes]}, 'active', ${now}, ${now})
    on conflict (user_id, provider) do update set
      external_account_id = excluded.external_account_id, account_label = excluded.account_label,
      scopes = excluded.scopes, status = 'active', last_error_code = null,
      connected_at = excluded.connected_at, last_checked_at = excluded.last_checked_at, updated_at = now()
    returning id`;
  const [row] = rows;
  if (row === undefined) {
    throw new Error("integration account upsert returned no row");
  }
  return row.id;
}

/** Replaces the account's credential with a newly sealed one whose record ID is `id`. */
export async function saveCredential(
  tx: Tx,
  input: { id: string; userId: string; accountId: string; sealed: Sealed; expiresAt: Date | null },
): Promise<void> {
  const { id, userId, accountId, sealed, expiresAt } = input;
  const { ciphertext, nonce, keyVersion } = sealed;
  await tx`delete from integration_credentials where account_id = ${accountId}`;
  await tx`
    insert into integration_credentials (id, user_id, account_id, ciphertext, nonce, key_version, expires_at)
    values (${id}, ${userId}, ${accountId}, ${ciphertext}, ${nonce}, ${keyVersion}, ${expiresAt})`;
}

export async function readCredential(
  tx: Tx,
  accountId: string,
): Promise<CredentialRow | undefined> {
  const rows = await tx<CredentialRow[]>`
    select id, ciphertext, nonce, key_version as "keyVersion", expires_at as "expiresAt"
    from integration_credentials where account_id = ${accountId}`;
  return rows[0];
}

/**
 * Stores refreshed tokens only if nobody refreshed since `previousNonce` was read; false when
 * another request won, so the caller uses that request's tokens instead.
 */
export async function replaceCredentialIf(
  tx: Tx,
  input: { id: string; previousNonce: Buffer; sealed: Sealed; expiresAt: Date | null },
): Promise<boolean> {
  const { id, previousNonce, sealed, expiresAt } = input;
  const { ciphertext, nonce, keyVersion } = sealed;
  const rows = await tx`
    update integration_credentials set ciphertext = ${ciphertext}, nonce = ${nonce},
      key_version = ${keyVersion}, expires_at = ${expiresAt}, updated_at = now()
    where id = ${id} and nonce = ${previousNonce} returning id`;
  return rows.length === 1;
}

/**
 * Records the health of the account holding this credential; false when the credential is gone
 * (disconnected, or replaced by a reconnect).
 */
export async function markAccount(
  tx: Tx,
  input: {
    credentialId: string;
    status: AccountRow["status"];
    errorCode: string | null;
    now: Date;
  },
): Promise<boolean> {
  const { credentialId, status, errorCode, now } = input;
  const rows = await tx`
    update integration_accounts set status = ${status}, last_error_code = ${errorCode},
      last_checked_at = ${now}, updated_at = now()
    where id = (select account_id from integration_credentials where id = ${credentialId})
    returning id`;
  return rows.length === 1;
}

/** Deletes the account by ID, so an account connected again meanwhile is never removed. */
export async function deleteAccount(tx: Tx, accountId: string): Promise<boolean> {
  const rows = await tx`delete from integration_accounts where id = ${accountId} returning id`;
  return rows.length === 1;
}

/** History (PRD INT "show history"): one audit row per connect, failure, refresh failure, disconnect. */
export async function recordAudit(
  tx: Tx,
  input: {
    userId: string;
    actor: "owner" | "system";
    action: string;
    provider: IntegrationProviderId;
    details: Record<string, string | boolean | string[]>;
  },
): Promise<void> {
  const { userId, actor, action, provider, details } = input;
  await tx`
    insert into audit_logs (id, user_id, actor, action, target, details)
    values (${uuidv7()}, ${userId}, ${actor}, ${action}, ${provider}, ${tx.json(details)})`;
}

/** The newest history of a provider: its own events and the calls and permission changes of its tools. */
export async function listHistory(
  tx: Tx,
  input: { provider: IntegrationProviderId; toolIds: readonly string[]; limit: number },
): Promise<{ id: string; at: Date; action: string; target: string }[]> {
  const { provider, toolIds, limit } = input;
  return await tx<{ id: string; at: Date; action: string; target: string }[]>`
    select id, created_at as at, action, target from audit_logs
    where target = ${provider} or target = any(${[...toolIds]})
    order by created_at desc, id desc
    limit ${limit}`;
}
