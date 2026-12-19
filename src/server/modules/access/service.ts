/**
 * Access service: sign-in by allowlisted GitHub identity, server-side sessions, revocation.
 * Public: signInWithGithub, resolveSession, isRecentSignIn, assertRecentSignIn, revokeSession, revokeOtherSessions.
 * Tokens are random, shown once, and stored only as a SHA-256 hash. A missing, expired, idle or
 * revoked session all look the same to the caller (undefined), so nothing is learned by probing.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Db } from "@/server/platform/db/tx";
import { uuidv7 } from "@/server/platform/db/ids";
import { withOwner } from "@/server/platform/db/with-owner";
import { REAUTH_REQUIRED } from "@/contracts/reauth";
import { ApiError, errors } from "@/server/platform/http/api-error";

export { ownerTimeZone, ownerToday } from "./profile";
export { profileContext } from "./profile-settings";
export {
  createOAuthState,
  OAUTH_STATE_TTL_MS,
  pkceVerifierFor,
  verifyOAuthState,
} from "./oauth-state";

const DAY_MS = 86_400_000;
export const SESSION_ABSOLUTE_MS = 30 * DAY_MS;
export const SESSION_IDLE_MS = 7 * DAY_MS;
/** Export and deletion need a sign-in at most this old (security 6). */
export const RECENT_SIGN_IN_MS = 15 * 60_000;
const TOKEN_BYTES = 32;

export type SessionHandle = { token: string; expiresAt: Date };
/** `signedInAt` is when this session was created by a sign-in (security 6: recent sign-in checks). */
export type ResolvedSession = { userId: string; sessionId: string; signedInAt: Date };
export type GithubIdentity = { id: string; login: string };

function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

async function isAllowed(sql: Db, githubId: string): Promise<boolean> {
  const rows =
    await sql`select 1 from allowed_identities where provider = 'github' and external_id = ${githubId}`;
  return rows.length > 0;
}

async function findUser(sql: Db, githubId: string): Promise<string | undefined> {
  const rows = await sql.begin(async (tx) => {
    await tx`select set_config('app.github_id', ${githubId}, true)`;
    return await tx<{ id: string }[]>`select id from users where github_id = ${githubId}`;
  });
  return rows[0]?.id;
}

const UNIQUE_VIOLATION = "23505";

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === UNIQUE_VIOLATION
  );
}

/**
 * Finds the user for a provider ID, creating them on first sign-in. Two simultaneous first
 * sign-ins race on the unique provider ID; the loser re-reads the winner's row.
 */
async function findOrCreateUser(sql: Db, identity: GithubIdentity): Promise<string> {
  const { id: githubId, login } = identity;
  const existing = await findUser(sql, githubId);
  if (existing !== undefined) {
    return existing;
  }
  const userId = uuidv7();
  try {
    await withOwner(sql, userId, async (tx) => {
      await tx`insert into users (id, github_id, login) values (${userId}, ${githubId}, ${login})`;
      await tx`insert into user_profiles (user_id, display_name) values (${userId}, ${login})`;
      await tx`insert into user_settings (user_id) values (${userId})`;
    });
  } catch (error) {
    const winner = isUniqueViolation(error) ? await findUser(sql, githubId) : undefined;
    if (winner === undefined) {
      throw error;
    }
    return winner;
  }
  return userId;
}

async function createSession(
  sql: Db,
  input: { userId: string; userAgent: string | null; now: Date },
): Promise<SessionHandle> {
  const { userId, userAgent, now } = input;
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_MS);
  await withOwner(
    sql,
    userId,
    (tx) =>
      tx`insert into sessions (id, user_id, token_hash, expires_at, last_seen_at, user_agent, created_at)
       values (${uuidv7()}, ${userId}, ${hashToken(token)}, ${expiresAt}, ${now}, ${userAgent}, ${now})`,
  );
  return { token, expiresAt };
}

/** Signs in an allowlisted GitHub identity. Anyone else gets a 403 and no user is created. */
export async function signInWithGithub(
  sql: Db,
  input: { identity: GithubIdentity; userAgent: string | null; now: Date },
): Promise<SessionHandle & { userId: string }> {
  const { identity, userAgent, now } = input;
  if (!(await isAllowed(sql, identity.id))) {
    throw errors.forbidden();
  }
  const userId = await findOrCreateUser(sql, identity);
  const session = await createSession(sql, { userId, userAgent, now });
  return { ...session, userId };
}

type SessionRow = {
  id: string;
  user_id: string;
  expires_at: Date;
  revoked_at: Date | null;
  last_seen_at: Date;
  created_at: Date;
};

/** Resolves a token to a session, refreshing its last-seen time. Undefined for anything not valid. */
export async function resolveSession(
  sql: Db,
  input: { token: string; now: Date },
): Promise<ResolvedSession | undefined> {
  const { token, now } = input;
  const hashHex = hashToken(token).toString("hex");
  return await sql.begin(async (tx) => {
    await tx`select set_config('app.session_hash', ${hashHex}, true)`;
    const [row] = await tx<
      SessionRow[]
    >`select id, user_id, expires_at, revoked_at, last_seen_at, created_at from sessions`;
    if (row === undefined) {
      return undefined;
    }
    const {
      id,
      user_id: userId,
      expires_at: expiresAt,
      revoked_at: revokedAt,
      last_seen_at: lastSeenAt,
      created_at: signedInAt,
    } = row;
    const isIdle = now.getTime() - lastSeenAt.getTime() > SESSION_IDLE_MS;
    if (revokedAt !== null || expiresAt <= now || isIdle) {
      return undefined;
    }
    await tx`update sessions set last_seen_at = ${now}, updated_at = ${now}`;
    return { userId, sessionId: id, signedInAt };
  });
}

/** True when the session's sign-in is no older than RECENT_SIGN_IN_MS. */
export function isRecentSignIn(session: ResolvedSession, now: Date): boolean {
  return now.getTime() - session.signedInAt.getTime() <= RECENT_SIGN_IN_MS;
}

/** Refuses (403 `reauth_required`) a session whose sign-in is older than RECENT_SIGN_IN_MS. */
export function assertRecentSignIn(session: ResolvedSession, now: Date): void {
  if (!isRecentSignIn(session, now)) {
    throw new ApiError({
      status: 403,
      code: REAUTH_REQUIRED,
      message: "For your security, sign in again to continue.",
    });
  }
}

/** Revokes one of the owner's sessions. Foreign or unknown IDs are a 404. */
export async function revokeSession(
  sql: Db,
  input: { userId: string; sessionId: string; now: Date },
): Promise<void> {
  const { userId, sessionId, now } = input;
  const rows = await withOwner(
    sql,
    userId,
    (tx) =>
      tx`update sessions set revoked_at = ${now}, updated_at = ${now} where id = ${sessionId} and revoked_at is null returning id`,
  );
  if (rows.length === 0) {
    throw errors.notFound();
  }
}

/** Revokes every session of the owner except the current one. Returns how many were revoked. */
export async function revokeOtherSessions(
  sql: Db,
  input: { userId: string; keepSessionId: string; now: Date },
): Promise<number> {
  const { userId, keepSessionId, now } = input;
  const rows = await withOwner(
    sql,
    userId,
    (tx) =>
      tx`update sessions set revoked_at = ${now}, updated_at = ${now} where id <> ${keepSessionId} and revoked_at is null returning id`,
  );
  return rows.length;
}
