/**
 * Credential encryption (architecture 06, section 5; ADR-056). Responsibility: seal and open small
 * secrets (OAuth tokens) with AES-256-GCM, a fresh 12-byte nonce per seal, the owning record's ID as
 * associated data (a sealed value copied onto another record does not open) and a key version so the
 * key can be rotated. Public: createKeyring(input), sealSecret, openSecret, type Keyring, type Sealed,
 * SecretUnreadableError.
 * The key is derived with HKDF-SHA256 from ENCRYPTION_KEY, which is separate from the database
 * credential; development and tests without one use a fixed development key (never production:
 * configuration refuses to start without ENCRYPTION_KEY there).
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const SALT = "sage-integration-credentials";
const DEVELOPMENT_SECRET = "sage-development-only-encryption-key";

export type Keyring = {
  readonly currentVersion: number;
  keyFor(version: number): Buffer | undefined;
};

export type Sealed = { ciphertext: Buffer; nonce: Buffer; keyVersion: number };

/** The sealed value cannot be opened: unknown key version, wrong record or tampered bytes. */
export class SecretUnreadableError extends Error {
  readonly code = "secret_unreadable";
}

function deriveKey(secret: string, version: number): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, SALT, `v${version}`, KEY_BYTES));
}

/**
 * Builds the keyring. `previous` holds earlier secrets by version for rotation; the current secret
 * gets `currentVersion`. Without a secret the fixed development key is used.
 */
export function createKeyring(input: {
  secret: string | undefined;
  currentVersion?: number;
  previous?: Readonly<Record<number, string>>;
}): Keyring {
  const { secret, currentVersion = 1, previous = {} } = input;
  const secrets = new Map<number, string>(
    Object.entries(previous).map(([version, value]) => [Number(version), value]),
  );
  secrets.set(currentVersion, secret ?? DEVELOPMENT_SECRET);
  const keys = new Map(
    [...secrets].map(([version, value]) => [version, deriveKey(value, version)]),
  );
  return { currentVersion, keyFor: (version) => keys.get(version) };
}

/** Seals `plaintext` for the record `recordId` with the current key. */
export function sealSecret(
  keyring: Keyring,
  input: { recordId: string; plaintext: string },
): Sealed {
  const { recordId, plaintext } = input;
  const { currentVersion } = keyring;
  const key = keyring.keyFor(currentVersion);
  if (key === undefined) {
    throw new SecretUnreadableError("No key for the current version");
  }
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(recordId, "utf8"));
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    ciphertext: Buffer.concat([body, cipher.getAuthTag()]),
    nonce,
    keyVersion: currentVersion,
  };
}

/** Opens a sealed value for `recordId`. Throws SecretUnreadableError, never returns partial text. */
export function openSecret(keyring: Keyring, input: Sealed & { recordId: string }): string {
  const { recordId, ciphertext, nonce, keyVersion } = input;
  const key = keyring.keyFor(keyVersion);
  if (key === undefined || nonce.length !== NONCE_BYTES || ciphertext.length < TAG_BYTES) {
    throw new SecretUnreadableError("Sealed value cannot be opened");
  }
  try {
    const decipher = createDecipheriv(ALGORITHM, key, nonce, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(recordId, "utf8"));
    decipher.setAuthTag(ciphertext.subarray(ciphertext.length - TAG_BYTES));
    const body = ciphertext.subarray(0, ciphertext.length - TAG_BYTES);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
  } catch {
    throw new SecretUnreadableError("Sealed value cannot be opened");
  }
}
