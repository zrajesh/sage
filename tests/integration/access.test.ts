import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  resolveSession,
  revokeOtherSessions,
  revokeSession,
  signInWithGithub,
  SESSION_ABSOLUTE_MS,
  SESSION_IDLE_MS,
} from "@/server/modules/access/service";
import { withOwner } from "@/server/platform/db/with-owner";
import { runMigrations } from "@/server/platform/db/migrate";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const now = new Date("2026-03-10T08:00:00Z");
const owner = { id: "5001", login: "sim-owner" };
const stranger = { id: "5002", login: "sim-stranger" };
const signIn = (identity = owner, at = now) =>
  signInWithGithub(sql, { identity, userAgent: "test", now: at });
const after = (ms: number) => new Date(now.getTime() + ms);

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await sql`truncate allowed_identities`;
  await sql`insert into allowed_identities (id, provider, external_id) values (gen_random_uuid(), 'github', ${owner.id})`;
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql`truncate allowed_identities`;
  await sql.end();
});

describe("sign in", () => {
  it("creates the owner and a session on first sign-in, and reuses the user later", async () => {
    const { userId: firstUser, token: firstToken } = await signIn();
    const { userId: secondUser, token: secondToken } = await signIn();
    expect(secondUser).toBe(firstUser);
    expect(firstToken).not.toBe(secondToken);
    const profiles = await withOwner(sql, firstUser, (tx) => tx`select user_id from user_profiles`);
    expect(profiles).toHaveLength(1);
  });

  it("refuses an identity that is not on the allowlist and creates nothing", async () => {
    await expect(signIn(stranger)).rejects.toMatchObject({ status: 403 });
    const found = await sql.begin(async (tx) => {
      await tx`select set_config('app.github_id', ${stranger.id}, true)`;
      return await tx`select id from users where github_id = ${stranger.id}`;
    });
    expect(found).toHaveLength(0);
  });

  it("stores only a hash of the token", async () => {
    const { token, userId } = await signIn();
    const rows = await withOwner(
      sql,
      userId,
      (tx) => tx`select token_hash from sessions where encode(token_hash, 'escape') = ${token}`,
    );
    expect(rows).toHaveLength(0);
    const all = await withOwner(
      sql,
      userId,
      (tx) => tx`select length(token_hash) as size from sessions limit 1`,
    );
    expect(all[0]).toEqual({ size: 32 });
  });
});

describe("sessions", () => {
  it("resolves a valid token to its owner", async () => {
    const { token, userId } = await signIn();
    expect(await resolveSession(sql, { token, now })).toMatchObject({ userId });
  });

  it("treats unknown tokens as no session", async () => {
    expect(await resolveSession(sql, { token: "not-a-token", now })).toBeUndefined();
  });

  it("expires sessions after the absolute lifetime", async () => {
    const { token } = await signIn();
    expect(
      await resolveSession(sql, { token, now: after(SESSION_ABSOLUTE_MS + 1) }),
    ).toBeUndefined();
  });

  it("expires idle sessions but keeps active ones alive", async () => {
    const { token } = await signIn();
    expect(await resolveSession(sql, { token, now: after(SESSION_IDLE_MS - 1000) })).toBeDefined();
    expect(
      await resolveSession(sql, { token, now: after(2 * SESSION_IDLE_MS - 2000) }),
    ).toBeDefined();
    expect(await resolveSession(sql, { token, now: after(4 * SESSION_IDLE_MS) })).toBeUndefined();
  });

  it("stops working as soon as it is revoked", async () => {
    const { token, userId } = await signIn();
    const resolved = await resolveSession(sql, { token, now });
    await revokeSession(sql, { userId, sessionId: resolved?.sessionId ?? "", now });
    expect(await resolveSession(sql, { token, now })).toBeUndefined();
  });

  it("will not let one owner revoke another owner's session", async () => {
    await sql`insert into allowed_identities (id, provider, external_id) values (gen_random_uuid(), 'github', ${stranger.id})`;
    const mine = await signIn();
    const theirs = await signIn(stranger);
    const theirSession = await resolveSession(sql, { token: theirs.token, now });
    await expect(
      revokeSession(sql, { userId: mine.userId, sessionId: theirSession?.sessionId ?? "", now }),
    ).rejects.toMatchObject({ status: 404 });
    expect(await resolveSession(sql, { token: theirs.token, now })).toBeDefined();
  });

  it("revokes all other sessions but keeps the current one", async () => {
    await sql`truncate sessions`;
    const { token: currentToken, userId: currentUser } = await signIn();
    const { token: otherToken } = await signIn();
    const currentSession = await resolveSession(sql, { token: currentToken, now });
    const count = await revokeOtherSessions(sql, {
      userId: currentUser,
      keepSessionId: currentSession?.sessionId ?? "",
      now,
    });
    expect(count).toBe(1);
    expect(await resolveSession(sql, { token: otherToken, now })).toBeUndefined();
    expect(await resolveSession(sql, { token: currentToken, now })).toBeDefined();
  });
});
