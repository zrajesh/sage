/**
 * Re-seals stored credentials under the current ENCRYPTION_KEY version right away, instead of waiting
 * for the daily job (runbook: docs/delivery/runbooks.md, section 2).
 *   pnpm secrets:reseal   reads DATABASE_URL, ENCRYPTION_KEY, ENCRYPTION_KEY_VERSION and
 *                         ENCRYPTION_KEY_PREVIOUS; prints counts only
 */
import { getConfig } from "../src/server/platform/config/config";
import { createKeyring } from "../src/server/platform/crypto/secret-box";
import { getDb } from "../src/server/platform/db/client";
import { resealCredentials } from "../src/workflows/reseal-credentials";

const { databaseUrl, encryption } = getConfig();
if (databaseUrl === undefined || encryption.secret === undefined) {
  throw new Error("Usage: DATABASE_URL=... ENCRYPTION_KEY=... pnpm secrets:reseal");
}
const db = getDb();
try {
  const keyring = createKeyring(encryption);
  const { resealed, unreadable } = await resealCredentials({ db, keyring });
  process.stdout.write(`Re-sealed ${resealed} credentials; ${unreadable} could not be opened\n`);
} finally {
  await db.end();
}
