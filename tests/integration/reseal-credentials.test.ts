import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectAccount, getAccessToken } from "@/server/modules/integrations/service";
import { addMcpServer } from "@/server/modules/mcp/service";
import { createKeyring, openSecret } from "@/server/platform/crypto/secret-box";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedMcp } from "@/server/platform/mcp/simulated-mcp";
import { createSimulatedOAuth } from "@/server/platform/oauth/simulated-oauth";
import { REQUESTED_SCOPES } from "@/server/platform/oauth/types";
import { resealCredentials } from "@/workflows/reseal-credentials";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const now = new Date("2026-12-20T08:00:00Z");
const oldSecret = "synthetic-old-encryption-key-for-tests-0001";
const newSecret = "synthetic-new-encryption-key-for-tests-0002";
const before = createKeyring({ secret: oldSecret });
const during = createKeyring({ secret: newSecret, currentVersion: 2, previous: { 1: oldSecret } });
const after = createKeyring({ secret: newSecret, currentVersion: 2 });
const github = createSimulatedOAuth("github", REQUESTED_SCOPES.github);
const redirectUri = "http://localhost:3000/api/v1/integrations/github/callback";

type Row = { id: string; ciphertext: Buffer; nonce: Buffer; keyVersion: number };

async function sealedRows(): Promise<{ tokens: Row[]; servers: Row[] }> {
  return await withOwner(sql, owner, async (tx) => ({
    tokens: await tx<Row[]>`
      select id, ciphertext, nonce, key_version as "keyVersion" from integration_credentials`,
    servers: await tx<Row[]>`
      select id, credential_ciphertext as ciphertext, credential_nonce as nonce,
        credential_key_version as "keyVersion" from mcp_servers order by name`,
  }));
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into users (id, github_id, login) values (${owner}, '9821', 'sim-9821')`,
  );
  const deps = { db: sql, userId: owner, oauth: github, keyring: before, now };
  await connectAccount({ ...deps, code: "sim-ok", redirectUri, codeVerifier: "v" });
  const mcp = { db: sql, userId: owner, client: createSimulatedMcp(), now: () => now };
  const servers = [
    { name: "Kept", url: "https://mcp.example.test/secured", keyring: before },
    {
      name: "Lost",
      url: "https://mcp.example.test/notes",
      keyring: createKeyring({ secret: "synthetic-key-nobody-has-anymore-000003" }),
    },
  ];
  for (const { name, url, keyring } of servers) {
    const added = await addMcpServer(
      { ...mcp, keyring },
      { name, url, credential: "sim-mcp-token" },
    );
    expect(added.status).toBe("ok");
  }
});

afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("re-sealing credentials after an ENCRYPTION_KEY rotation (ADR-153)", () => {
  it("moves every readable credential to the new key and leaves the unreadable one alone", async () => {
    const { tokens, servers } = await sealedRows();
    expect([...tokens, ...servers].map(({ keyVersion }) => keyVersion)).toEqual([1, 1, 1]);
    const lost = servers[1];

    expect(await resealCredentials({ db: sql, keyring: during })).toEqual({
      resealed: 2,
      unreadable: 1,
    });

    const { tokens: newTokens, servers: newServers } = await sealedRows();
    const [token] = newTokens;
    const [kept, stillLost] = newServers;
    expect([token?.keyVersion, kept?.keyVersion, stillLost?.keyVersion]).toEqual([2, 2, 1]);
    expect(stillLost).toEqual(lost);
    if (kept === undefined) throw new Error("expected the kept server");
    const { id: recordId, ...sealed } = kept;
    expect(openSecret(after, { ...sealed, recordId })).toBe("sim-mcp-token");
    const deps = { db: sql, userId: owner, oauth: github, keyring: after, now };
    expect((await getAccessToken(deps)).status).toBe("ok");
  });

  it("changes nothing when run again", async () => {
    const rows = await sealedRows();
    expect(await resealCredentials({ db: sql, keyring: during })).toEqual({
      resealed: 0,
      unreadable: 1,
    });
    expect(await sealedRows()).toEqual(rows);
  });
});
