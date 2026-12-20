/**
 * Re-seals stored credentials under the current ENCRYPTION_KEY version after a rotation (architecture
 * 06 section 5, ADR-153): connected-account tokens and MCP server credentials sealed with an older
 * version are opened with the keyring's previous key and sealed again, owner by owner, with the same
 * record ID as associated data. A value no key opens is left as it is (its integration already asks
 * for a reconnect). Counts only are returned and logged. Public: resealCredentials, type ResealResult.
 */
import { listOwnerIds } from "@/server/platform/db/owners";
import {
  openSecret,
  sealSecret,
  SecretUnreadableError,
  type Keyring,
} from "@/server/platform/crypto/secret-box";
import type { Db, Tx } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";

export type ResealResult = { resealed: number; unreadable: number };

type SealedRow = { id: string; ciphertext: Buffer; nonce: Buffer; keyVersion: number };

/** Opens and re-seals one value; undefined when no key in the keyring opens it. */
function reseal(keyring: Keyring, row: SealedRow) {
  const { id: recordId } = row;
  try {
    return sealSecret(keyring, { recordId, plaintext: openSecret(keyring, { ...row, recordId }) });
  } catch (error) {
    if (error instanceof SecretUnreadableError) return undefined;
    throw error;
  }
}

async function resealOwner(tx: Tx, keyring: Keyring): Promise<ResealResult> {
  const { currentVersion } = keyring;
  const tokens = await tx<SealedRow[]>`
    select id, ciphertext, nonce, key_version as "keyVersion" from integration_credentials
    where key_version <> ${currentVersion} for update`;
  const servers = await tx<SealedRow[]>`
    select id, credential_ciphertext as ciphertext, credential_nonce as nonce,
      credential_key_version as "keyVersion"
    from mcp_servers
    where credential_key_version is not null and credential_key_version <> ${currentVersion}
    for update`;
  let resealed = 0;
  for (const row of tokens) {
    const sealed = reseal(keyring, row);
    if (sealed === undefined) continue;
    const { ciphertext, nonce, keyVersion } = sealed;
    await tx`update integration_credentials set ciphertext = ${ciphertext}, nonce = ${nonce},
      key_version = ${keyVersion}, updated_at = now() where id = ${row.id}`;
    resealed += 1;
  }
  for (const row of servers) {
    const sealed = reseal(keyring, row);
    if (sealed === undefined) continue;
    const { ciphertext, nonce, keyVersion } = sealed;
    await tx`update mcp_servers set credential_ciphertext = ${ciphertext},
      credential_nonce = ${nonce}, credential_key_version = ${keyVersion}, updated_at = now()
      where id = ${row.id}`;
    resealed += 1;
  }
  return { resealed, unreadable: tokens.length + servers.length - resealed };
}

/** Re-seals every owner's credentials that use an older key version. Safe to run repeatedly. */
export async function resealCredentials(input: {
  db: Db;
  keyring: Keyring;
}): Promise<ResealResult> {
  const { db, keyring } = input;
  const total: ResealResult = { resealed: 0, unreadable: 0 };
  for (const userId of await listOwnerIds(db)) {
    const { resealed, unreadable } = await withOwner(db, userId, (tx) => resealOwner(tx, keyring));
    total.resealed += resealed;
    total.unreadable += unreadable;
  }
  return total;
}
