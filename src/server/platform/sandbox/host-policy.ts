/**
 * Allowed-host policy for sandboxes (ADV-3, ADV-4). Responsibility: decide which host names may be
 * put on a sandbox's allowed list and whether a host the code asks for is on it. Only public DNS
 * names qualify: no address literals, no single-label names, no local or internal suffixes, so an
 * allowed list can never open the way to the machine or its network. Matching is exact; a
 * subdomain needs its own entry. Pure. Public: normalizeHost(value), isAllowedHost(host, allowed).
 */

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
const MAX_NAME_LENGTH = 253;
const PRIVATE_SUFFIXES = [
  "localhost",
  "local",
  "internal",
  "intranet",
  "lan",
  "home",
  "corp",
  "private",
  "localdomain",
  "home.arpa",
  "in-addr.arpa",
  "ip6.arpa",
];

function hasPrivateSuffix(name: string): boolean {
  return PRIVATE_SUFFIXES.some((suffix) => name === suffix || name.endsWith(`.${suffix}`));
}

/**
 * The host name in canonical form (lower case, no trailing dot), or undefined when it may not be
 * allowed: not a DNS name, an address literal, a single label or a private suffix.
 */
export function normalizeHost(value: string): string | undefined {
  const name = value.trim().toLowerCase().replace(/\.$/u, "");
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) return undefined;
  const labels = name.split(".");
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label))) return undefined;
  // A numeric last label means an address literal such as 10.0.0.1 (or a shortened form).
  const last = labels.at(-1) ?? "";
  if (/^[0-9]+$/u.test(last)) return undefined;
  return hasPrivateSuffix(name) ? undefined : name;
}

/** True only when `host` is exactly one of the allowed names (after normalizing both). */
export function isAllowedHost(host: string, allowed: readonly string[]): boolean {
  const name = normalizeHost(host);
  if (name === undefined) return false;
  return allowed.some((entry) => normalizeHost(entry) === name);
}
