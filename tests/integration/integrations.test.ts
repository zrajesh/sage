import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  checkIntegrationHealth,
  connectAccount,
  disconnectIntegration,
  getAccessToken,
  integrationAccess,
  isSourceEnabled,
  listIntegrations,
  markFailure,
  revokeAllAtProviders,
  type IntegrationDeps,
} from "@/server/modules/integrations/service";
import { postgresPorts } from "@/server/modules/tools/postgres-ports";
import { createRegistry } from "@/server/modules/tools/registry";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedOAuth, type SimulatedOAuth } from "@/server/platform/oauth/simulated-oauth";
import { REQUESTED_SCOPES } from "@/server/platform/oauth/types";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 12 });
const owner = uuidv7();
const stranger = uuidv7();
const now = new Date("2026-03-10T08:00:00Z");
const minutesLater = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const keyring = createKeyring({ secret: "integration-test-key" });
const redirectUri = "http://localhost:3000/api/v1/integrations/github/callback";

let github: SimulatedOAuth;
let google: SimulatedOAuth;
let auditBefore = 0;

function deps(input: { oauth?: SimulatedOAuth; userId?: string; at?: Date } = {}): IntegrationDeps {
  const { oauth = github, userId = owner, at = now } = input;
  return { db: sql, userId, oauth, keyring, now: at };
}

async function connect(input: { oauth?: SimulatedOAuth; userId?: string; code?: string } = {}) {
  const { code = "sim-ok", ...rest } = input;
  return await connectAccount({ ...deps(rest), code, redirectUri, codeVerifier: "v" });
}

async function allAuditActions(): Promise<string[]> {
  const rows = await withOwner(
    sql,
    owner,
    (tx) =>
      tx<{ action: string }[]>`
        select action from audit_logs where action like 'integration.%' order by id`,
  );
  return rows.map(({ action }) => action);
}

/** The owner's integration audit entries written during the current test. */
async function auditActions(): Promise<string[]> {
  return (await allAuditActions()).slice(auditBefore);
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, githubId] of [
    [owner, "9101"],
    [stranger, "9102"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${githubId}, ${`sim-${githubId}`})`,
    );
  }
});
beforeEach(async () => {
  const { github: githubScopes, google: googleScopes } = REQUESTED_SCOPES;
  github = createSimulatedOAuth("github", githubScopes);
  google = createSimulatedOAuth("google", googleScopes);
  await sql`truncate integration_accounts cascade`;
  auditBefore = (await allAuditActions()).length;
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("connecting", () => {
  it("stores the account with sealed tokens and lists it without credentials", async () => {
    const summary = await connect();
    expect(summary).toMatchObject({
      provider: "github",
      status: "connected",
      accountLabel: "sim-owner",
      scopes: [...REQUESTED_SCOPES.github],
    });
    expect(JSON.stringify(summary)).not.toContain("sim-github-access");
    const stored = await withOwner(
      sql,
      owner,
      (tx) => tx<{ ciphertext: Buffer }[]>`select ciphertext from integration_credentials`,
    );
    expect(stored).toHaveLength(1);
    expect(stored[0]?.ciphertext.toString("latin1")).not.toContain("sim-github");
    const list = await withOwner(sql, owner, (tx) => listIntegrations(tx));
    expect(list.map(({ provider, status }) => [provider, status])).toEqual([
      ["github", "connected"],
      ["google", "not_connected"],
    ]);
    expect(await auditActions()).toEqual(["integration.connected"]);
  });

  it("refuses a forged consent code and stores nothing", async () => {
    await expect(connect({ code: "forged" })).rejects.toMatchObject({ code: "denied" });
    expect(
      await withOwner(sql, owner, (tx) => tx`select id from integration_accounts`),
    ).toHaveLength(0);
  });

  it("keeps each owner's accounts and credentials to themselves", async () => {
    await connect();
    const theirs = await withOwner(sql, stranger, (tx) => listIntegrations(tx));
    expect(theirs.every(({ status }) => status === "not_connected")).toBe(true);
    expect(await getAccessToken(deps({ userId: stranger }))).toEqual({
      status: "unavailable",
      reason: "not_connected",
    });
    const visible = await withOwner(
      sql,
      stranger,
      (tx) => tx`select id from integration_credentials`,
    );
    expect(visible).toHaveLength(0);
    await expect(disconnectIntegration(deps({ userId: stranger }))).rejects.toMatchObject({
      status: 404,
    });
    expect(await withOwner(sql, owner, (tx) => isSourceEnabled(tx, "github"))).toBe(true);
    expect(await withOwner(sql, stranger, (tx) => isSourceEnabled(tx, "github"))).toBe(false);
  });

  it("makes only the sources whose scope was granted available", async () => {
    await connect({ oauth: google, code: "sim-partial" });
    const [, googleSummary] = await withOwner(sql, owner, (tx) => listIntegrations(tx));
    expect(googleSummary?.sources).toEqual([
      { id: "gmail", label: "Gmail", isAvailable: true },
      { id: "calendar", label: "Calendar", isAvailable: false },
    ]);
    expect(await withOwner(sql, owner, (tx) => isSourceEnabled(tx, "calendar"))).toBe(false);
    expect(await withOwner(sql, owner, (tx) => isSourceEnabled(tx, "unknown"))).toBe(false);
  });
});

describe("tool executor sources (ACT-4)", () => {
  it("lets a tool read a source only while its integration is connected and healthy", async () => {
    const { sources } = postgresPorts({ db: sql, registry: createRegistry([]) });
    expect(await sources.isEnabled(owner, "github")).toBe(false);
    await connect();
    expect(await sources.isEnabled(owner, "github")).toBe(true);
    expect(await sources.isEnabled(stranger, "github")).toBe(false);
    github.revokeAll();
    await checkIntegrationHealth(deps({ at: minutesLater(5) }));
    expect(await sources.isEnabled(owner, "github")).toBe(false);
  });
});

describe("access tokens", () => {
  it("uses the stored token while it is fresh and refreshes shortly before expiry", async () => {
    await connect();
    const fresh = await getAccessToken(deps());
    expect(fresh).toMatchObject({ status: "ok", accessToken: "sim-github-access-1-1" });
    const nearExpiry = await getAccessToken(deps({ at: minutesLater(57) }));
    expect(nearExpiry).toMatchObject({ status: "ok", accessToken: "sim-github-access-1-2" });
    const after = await getAccessToken(deps({ at: minutesLater(58) }));
    expect(after).toEqual(nearExpiry);
  });

  it("refreshes once when many requests race, and every request gets the stored token", async () => {
    await connect();
    const results = await Promise.all(
      Array.from({ length: 8 }, () => getAccessToken(deps({ at: minutesLater(58) }))),
    );
    const stored = await getAccessToken(deps({ at: minutesLater(59) }));
    expect(stored.status).toBe("ok");
    expect(results).toEqual(Array.from({ length: 8 }, () => stored));
    const [account] = await withOwner(
      sql,
      owner,
      (tx) => tx<{ status: string }[]>`select status from integration_accounts`,
    );
    expect(account?.status).toBe("active");
  });

  it("marks the account for reconnecting when the grant was revoked at the provider", async () => {
    await connect();
    github.revokeAll();
    expect(await getAccessToken(deps({ at: minutesLater(58) }))).toEqual({
      status: "unavailable",
      reason: "needs_reconnect",
    });
    expect(await withOwner(sql, owner, (tx) => isSourceEnabled(tx, "github"))).toBe(false);
    const [summary] = await withOwner(sql, owner, (tx) => listIntegrations(tx));
    expect(summary).toMatchObject({ status: "needs_reconnect", lastErrorCode: "revoked" });
    expect(await auditActions()).toEqual(["integration.connected", "integration.failed"]);
    await connect();
    expect(await withOwner(sql, owner, (tx) => isSourceEnabled(tx, "github"))).toBe(true);
  });

  it("keeps a still-valid token during an outage and stays connected", async () => {
    await connect();
    github.setOutage(true);
    expect(await getAccessToken(deps({ at: minutesLater(57) }))).toMatchObject({
      status: "ok",
      accessToken: "sim-github-access-1-1",
    });
    expect(await getAccessToken(deps({ at: minutesLater(61) }))).toEqual({
      status: "unavailable",
      reason: "provider_unavailable",
    });
    const [summary] = await withOwner(sql, owner, (tx) => listIntegrations(tx));
    expect(summary).toMatchObject({ status: "connected", lastErrorCode: "unavailable" });
  });

  it("asks for a reconnect when the stored credential cannot be opened", async () => {
    await connect();
    const otherKey = createKeyring({ secret: "a-different-key" });
    expect(await getAccessToken({ ...deps(), keyring: otherKey })).toEqual({
      status: "unavailable",
      reason: "needs_reconnect",
    });
    const [summary] = await withOwner(sql, owner, (tx) => listIntegrations(tx));
    expect(summary?.lastErrorCode).toBe("credentials_unreadable");
  });
});

describe("late provider answers", () => {
  it("never marks an account reconnected after the refused token was handed out (B8)", async () => {
    await connect();
    const access = integrationAccess(deps());
    const { status, credentialId = "" } = await access.accessToken();
    expect(status).toBe("ok");
    await connect();
    await access.onRevoked();
    await markFailure(deps(), { credentialId, errorCode: "revoked" });
    const [summary] = await withOwner(sql, owner, (tx) => listIntegrations(tx));
    expect(summary).toMatchObject({ status: "connected", lastErrorCode: null });
    expect(await auditActions()).toEqual(["integration.connected", "integration.connected"]);
    const current = integrationAccess(deps());
    expect((await current.accessToken()).status).toBe("ok");
    await current.onRevoked();
    const [after] = await withOwner(sql, owner, (tx) => listIntegrations(tx));
    expect(after).toMatchObject({ status: "needs_reconnect", lastErrorCode: "revoked" });
  });
});

describe("health and disconnect", () => {
  it("records a healthy check, then a revoked grant", async () => {
    await connect();
    expect(await checkIntegrationHealth(deps({ at: minutesLater(10) }))).toEqual({
      provider: "github",
      status: "connected",
      lastErrorCode: null,
    });
    github.revokeAll();
    expect(await checkIntegrationHealth(deps({ at: minutesLater(20) }))).toEqual({
      provider: "github",
      status: "needs_reconnect",
      lastErrorCode: "revoked",
    });
  });

  it("revokes at the provider, then deletes the account and its credentials", async () => {
    await connect();
    expect(await disconnectIntegration(deps())).toEqual({
      provider: "github",
      isRevokedAtProvider: true,
    });
    expect(github.revokedTokens).toEqual(["sim-github-refresh-1-1"]);
    expect(
      await withOwner(sql, owner, (tx) => tx`select id from integration_credentials`),
    ).toHaveLength(0);
    expect(
      await withOwner(sql, owner, (tx) => tx`select id from integration_accounts`),
    ).toHaveLength(0);
    expect(await withOwner(sql, owner, (tx) => isSourceEnabled(tx, "github"))).toBe(false);
    expect(await auditActions()).toEqual(["integration.connected", "integration.disconnected"]);
  });

  it("still deletes everything when the provider cannot be reached, and says so", async () => {
    await connect();
    github.setOutage(true);
    expect(await disconnectIntegration(deps())).toEqual({
      provider: "github",
      isRevokedAtProvider: false,
    });
    expect(
      await withOwner(sql, owner, (tx) => tx`select id from integration_credentials`),
    ).toHaveLength(0);
  });

  it("revokes every connected grant before account deletion, and lists those it could not", async () => {
    await connect();
    await connect({ oauth: google });
    google.setOutage(true);
    const oauthFor = (provider: string) => (provider === "github" ? github : google);
    expect(await revokeAllAtProviders({ ...deps(), oauthFor })).toEqual(["google"]);
    expect(github.revokedTokens).toEqual(["sim-github-refresh-1-1"]);
    expect(google.revokedTokens).toEqual([]);
    // Another owner's grants are not touched.
    expect(await revokeAllAtProviders({ ...deps({ userId: stranger }), oauthFor })).toEqual([]);
    expect(github.revokedTokens).toHaveLength(1);
  });
});
