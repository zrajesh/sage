import { describe, expect, it } from "vitest";
import { createKeyring, openSecret, sealSecret, SecretUnreadableError } from "./secret-box";

const RECORD = "0190f0a0-0000-7000-8000-000000000001";
const OTHER_RECORD = "0190f0a0-0000-7000-8000-000000000002";
const keyring = createKeyring({ secret: "unit-test-secret-unit-test-secret-1234" });

describe("secret box", () => {
  it("opens what it sealed for the same record", () => {
    const sealed = sealSecret(keyring, { recordId: RECORD, plaintext: "synthetic-token" });
    const { ciphertext, keyVersion } = sealed;
    expect(openSecret(keyring, { ...sealed, recordId: RECORD })).toBe("synthetic-token");
    expect(ciphertext.toString("utf8")).not.toContain("synthetic-token");
    expect(keyVersion).toBe(1);
  });

  it("uses a fresh nonce for every seal", () => {
    const { nonce, ciphertext } = sealSecret(keyring, { recordId: RECORD, plaintext: "same" });
    const again = sealSecret(keyring, { recordId: RECORD, plaintext: "same" });
    const { nonce: nextNonce, ciphertext: nextCiphertext } = again;
    expect(nonce.equals(nextNonce)).toBe(false);
    expect(ciphertext.equals(nextCiphertext)).toBe(false);
  });

  it("refuses a value moved to another record", () => {
    const sealed = sealSecret(keyring, { recordId: RECORD, plaintext: "synthetic-token" });
    expect(() => openSecret(keyring, { ...sealed, recordId: OTHER_RECORD })).toThrow(
      SecretUnreadableError,
    );
  });

  it("refuses tampered bytes and short input", () => {
    const sealed = sealSecret(keyring, { recordId: RECORD, plaintext: "synthetic-token" });
    const tampered = Buffer.from(sealed.ciphertext);
    tampered[0] = (tampered[0] ?? 0) ^ 1;
    expect(() =>
      openSecret(keyring, { ...sealed, ciphertext: tampered, recordId: RECORD }),
    ).toThrow(SecretUnreadableError);
    expect(() =>
      openSecret(keyring, { ...sealed, ciphertext: Buffer.alloc(4), recordId: RECORD }),
    ).toThrow(SecretUnreadableError);
  });

  it("refuses a value sealed with another key", () => {
    const sealed = sealSecret(keyring, { recordId: RECORD, plaintext: "synthetic-token" });
    const other = createKeyring({ secret: "another-unit-test-secret-another-12345" });
    expect(() => openSecret(other, { ...sealed, recordId: RECORD })).toThrow(SecretUnreadableError);
  });

  it("opens values sealed with a previous key version after rotation", () => {
    const old = createKeyring({ secret: "old-unit-test-secret-old-unit-test-1234" });
    const sealed = sealSecret(old, { recordId: RECORD, plaintext: "synthetic-token" });
    const rotated = createKeyring({
      secret: "new-unit-test-secret-new-unit-test-1234",
      currentVersion: 2,
      previous: { 1: "old-unit-test-secret-old-unit-test-1234" },
    });
    expect(openSecret(rotated, { ...sealed, recordId: RECORD })).toBe("synthetic-token");
    expect(sealSecret(rotated, { recordId: RECORD, plaintext: "x" }).keyVersion).toBe(2);
    expect(() => openSecret(rotated, { ...sealed, keyVersion: 7, recordId: RECORD })).toThrow(
      SecretUnreadableError,
    );
  });
});
