/**
 * Backup archive envelope (architecture 07, section 7): compressed, then encrypted with a key derived
 * from BACKUP_KEY, which is separate from the database and ENCRYPTION_KEY and kept by the owner
 * outside the hosting account. Layout: 8-byte magic, 16-byte salt, 12-byte nonce, AES-256-GCM
 * ciphertext, 16-byte tag. The magic is associated data, so a changed header does not open.
 * Public: sealBackup, openBackup, BackupUnreadableError, BACKUP_MAGIC.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

export const BACKUP_MAGIC = Buffer.from("SAGEBK01", "ascii");
const SALT_BYTES = 16;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = BACKUP_MAGIC.length + SALT_BYTES + NONCE_BYTES;
const MIN_KEY_LENGTH = 32;

/** Wrong key, a changed or cut file, or not a Sage backup at all. Never returns partial data. */
export class BackupUnreadableError extends Error {
  readonly code = "backup_unreadable";
}

function deriveKey(secret: string, salt: Buffer): Buffer {
  if (secret.length < MIN_KEY_LENGTH) {
    throw new BackupUnreadableError(`The backup key must be at least ${MIN_KEY_LENGTH} characters`);
  }
  return Buffer.from(hkdfSync("sha256", secret, salt, "sage-backup-v1", 32));
}

/** Compresses and encrypts `plaintext` with a fresh salt and nonce. */
export function sealBackup(input: { key: string; plaintext: Uint8Array }): Buffer {
  const { key, plaintext } = input;
  const salt = randomBytes(SALT_BYTES);
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(key, salt), nonce);
  cipher.setAAD(BACKUP_MAGIC);
  const body = Buffer.concat([cipher.update(gzipSync(plaintext)), cipher.final()]);
  return Buffer.concat([BACKUP_MAGIC, salt, nonce, body, cipher.getAuthTag()]);
}

/** Checks, decrypts and decompresses a sealed backup. Throws BackupUnreadableError on any fault. */
export function openBackup(input: { key: string; sealed: Uint8Array }): Buffer {
  const sealed = Buffer.from(input.sealed);
  const { key: secret } = input;
  const magic = sealed.subarray(0, BACKUP_MAGIC.length);
  if (sealed.length < HEADER_BYTES + TAG_BYTES || !magic.equals(BACKUP_MAGIC)) {
    throw new BackupUnreadableError("This file is not a Sage backup");
  }
  const salt = sealed.subarray(BACKUP_MAGIC.length, BACKUP_MAGIC.length + SALT_BYTES);
  const nonce = sealed.subarray(BACKUP_MAGIC.length + SALT_BYTES, HEADER_BYTES);
  const key = deriveKey(secret, salt);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAAD(BACKUP_MAGIC);
    decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
    const body = sealed.subarray(HEADER_BYTES, sealed.length - TAG_BYTES);
    return gunzipSync(Buffer.concat([decipher.update(body), decipher.final()]));
  } catch {
    throw new BackupUnreadableError("The backup cannot be opened: wrong key or a damaged file");
  }
}
