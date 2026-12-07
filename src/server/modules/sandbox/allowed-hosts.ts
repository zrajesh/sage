/**
 * The owner's allowed-domain list for browser actions (ADV-3; ADR-087), kept under the
 * `browserAllowedHosts` key of `user_settings.settings`. Only public DNS names qualify and matching
 * is exact (platform/sandbox/host-policy.ts); the list is empty until the owner adds a site, and
 * with an empty list no browser tool is offered. Public: getAllowedHosts, setAllowedHosts,
 * parseAllowedHosts, MAX_ALLOWED_HOSTS.
 */
import type { Tx } from "@/server/platform/db/tx";
import { normalizeHost } from "@/server/platform/sandbox/host-policy";
import { SANDBOX_LIMITS } from "@/server/platform/sandbox/types";

export const MAX_ALLOWED_HOSTS = SANDBOX_LIMITS.maxAllowedHosts;
const KEY = "browserAllowedHosts";

/**
 * The entries as canonical host names, in order and without repeats, or the entries that cannot be
 * allowed. A pasted address (https://docs.example/page) counts as its host name.
 */
export function parseAllowedHosts(
  entries: readonly string[],
): { hosts: string[] } | { invalid: string[] } | { tooMany: true } {
  const hosts: string[] = [];
  const invalid: string[] = [];
  for (const entry of entries) {
    const bare = entry
      .trim()
      .replace(/^https:\/\//iu, "")
      .replace(/\/.*$/u, "");
    const host = normalizeHost(bare);
    if (host === undefined) invalid.push(entry);
    else if (!hosts.includes(host)) hosts.push(host);
  }
  if (invalid.length > 0) return { invalid };
  return hosts.length > MAX_ALLOWED_HOSTS ? { tooMany: true } : { hosts };
}

export async function getAllowedHosts(tx: Tx): Promise<string[]> {
  const rows = await tx<{ value: unknown }[]>`
    select settings -> ${KEY} as value from user_settings`;
  const value = rows[0]?.value;
  if (!Array.isArray(value)) return [];
  // Stored values were checked when saved; check again so a bad row can never widen the list.
  const parsed = parseAllowedHosts(value.filter((entry) => typeof entry === "string"));
  return "hosts" in parsed ? parsed.hosts : [];
}

/** Replaces the list with already parsed host names. */
export async function setAllowedHosts(
  tx: Tx,
  input: { userId: string; hosts: readonly string[] },
): Promise<string[]> {
  const { userId, hosts } = input;
  const patch = { [KEY]: hosts };
  await tx`
    insert into user_settings (user_id, settings) values (${userId}, ${tx.json(patch)})
    on conflict (user_id) do update
    set settings = user_settings.settings || ${tx.json(patch)}, updated_at = now()`;
  return [...hosts];
}
