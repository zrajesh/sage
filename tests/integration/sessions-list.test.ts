import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assertRecentSignIn,
  RECENT_SIGN_IN_MS,
  resolveSession,
  revokeSession,
  signInWithGithub,
  SESSION_IDLE_MS,
} from "@/server/modules/access/service";
import { listSessions } from "@/server/modules/access/sessions";
import { runMigrations } from "@/server/platform/db/migrate";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const now = new Date("2026-04-02T10:00:00Z");
const owner = { id: "5101", login: "sim-sessions-owner" };
const stranger = { id: "5102", login: "sim-sessions-stranger" };
const CHROME_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0 Safari/537.36";
const SAFARI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const signIn = (identity: typeof owner, userAgent: string | null, at = now) =>
  signInWithGithub(sql, { identity, userAgent, now: at });

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const { id } of [owner, stranger]) {
    await sql`insert into allowed_identities (id, provider, external_id)
      values (gen_random_uuid(), 'github', ${id}) on conflict do nothing`;
  }
});

afterAll(async () => {
  // Row-level security hides users from a plain delete; truncate empties the disposable database.
  await sql`truncate users cascade`;
  await sql`delete from allowed_identities where external_id in (${owner.id}, ${stranger.id})`;
  await sql.end();
});

describe("session list", () => {
  it("lists only active sessions, newest activity first, with the current one marked", async () => {
    const old = await signIn(owner, null, new Date(now.getTime() - SESSION_IDLE_MS - 60_000));
    const revoked = await signIn(owner, "test");
    const phone = await signIn(owner, SAFARI_IPHONE, new Date(now.getTime() - 60_000));
    const current = await signIn(owner, CHROME_MAC);
    await signIn(stranger, CHROME_MAC);
    const { userId } = current;
    const resolved = await resolveSession(sql, { token: current.token, now });
    const revokedSession = await resolveSession(sql, { token: revoked.token, now });
    if (resolved === undefined || revokedSession === undefined) throw new Error("no session");
    await revokeSession(sql, { userId, sessionId: revokedSession.sessionId, now });

    const items = await listSessions(sql, {
      userId,
      currentSessionId: resolved.sessionId,
      now,
      idleMs: SESSION_IDLE_MS,
    });
    expect(items.map(({ device, isCurrent }) => ({ device, isCurrent }))).toEqual([
      { device: "Chrome on macOS", isCurrent: true },
      { device: "Safari on iPhone", isCurrent: false },
    ]);
    expect(old.userId).toBe(userId);
    expect(phone.userId).toBe(userId);
  });
});

describe("recent sign-in", () => {
  it("allows export and deletion only within 15 minutes of signing in", async () => {
    const signedIn = await signIn(owner, null);
    const resolved = await resolveSession(sql, { token: signedIn.token, now });
    if (resolved === undefined) throw new Error("no session");
    expect(resolved.signedInAt.toISOString()).toBe(now.toISOString());
    const later = (ms: number) => new Date(now.getTime() + ms);
    expect(() => {
      assertRecentSignIn(resolved, later(RECENT_SIGN_IN_MS));
    }).not.toThrow();
    expect(() => {
      assertRecentSignIn(resolved, later(RECENT_SIGN_IN_MS + 1000));
    }).toThrow(expect.objectContaining({ status: 403, code: "reauth_required" }));
  });
});
