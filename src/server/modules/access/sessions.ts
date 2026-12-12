/**
 * The owner's signed-in sessions for Settings (ACC-3; ADR-096): active ones only (not revoked,
 * expired or idle), this device first, then newest activity, each with a device name read from its
 * user agent. No address or location is stored, so none is shown. Public: listSessions, deviceName.
 */
import type { SessionItem } from "@/contracts/sessions";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";

const MAX_SESSIONS = 50;

const BROWSERS = [
  ["Edge", /Edg\//u],
  ["Opera", /OPR\//u],
  ["Firefox", /Firefox\//u],
  ["Chrome", /(Chrome|CriOS)\//u],
  ["Safari", /Safari\//u],
] as const;

const SYSTEMS = [
  ["iPhone", /iPhone/u],
  ["iPad", /iPad/u],
  ["Android", /Android/u],
  ["Windows", /Windows/u],
  ["macOS", /Mac OS X|Macintosh/u],
  ["ChromeOS", /CrOS/u],
  ["Linux", /Linux/u],
] as const;

/** "Chrome on macOS", "Safari on iPhone"; "Unknown device" when the agent says nothing useful. */
export function deviceName(userAgent: string | null): string {
  if (userAgent === null || userAgent.trim() === "") return "Unknown device";
  const browser = BROWSERS.find(([, pattern]) => pattern.test(userAgent))?.[0];
  const system = SYSTEMS.find(([, pattern]) => pattern.test(userAgent))?.[0];
  if (browser === undefined && system === undefined) return "Unknown device";
  if (browser === undefined) return system ?? "Unknown device";
  return system === undefined ? browser : `${browser} on ${system}`;
}

type Row = { id: string; user_agent: string | null; created_at: Date; last_seen_at: Date };

export async function listSessions(
  sql: Db,
  input: { userId: string; currentSessionId: string; now: Date; idleMs: number },
): Promise<SessionItem[]> {
  const { userId, currentSessionId, now, idleMs } = input;
  const idleSince = new Date(now.getTime() - idleMs);
  const rows = await withOwner(
    sql,
    userId,
    (tx) => tx<Row[]>`
      select id, user_agent, created_at, last_seen_at from sessions
      where revoked_at is null and expires_at > ${now} and last_seen_at >= ${idleSince}
      order by id = ${currentSessionId} desc, last_seen_at desc, id desc
      limit ${MAX_SESSIONS}`,
  );
  return rows.map(({ id, user_agent, created_at, last_seen_at }) => ({
    id,
    device: deviceName(user_agent),
    createdAt: created_at.toISOString(),
    lastSeenAt: last_seen_at.toISOString(),
    isCurrent: id === currentSessionId,
  }));
}
