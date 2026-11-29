/**
 * Public-address policy for outbound fetches (security section 9, SSRF guard).
 * Public: isPublicAddress(address). Private, loopback, link-local, carrier-grade NAT, metadata,
 * documentation, multicast and reserved ranges are refused, for IPv4, IPv6 and IPv4 embedded in
 * IPv6 (mapped and NAT64), so a hostile name cannot point the server at its own network.
 */
import { BlockList, isIPv4, isIPv6 } from "node:net";

const BLOCKED_V4: readonly [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

const BLOCKED_V6: readonly [string, number][] = [
  // IPv4-compatible (deprecated) addresses, which include :: and ::1.
  ["::", 96],
  // SIIT translated addresses and local-use NAT64 can reach IPv4 networks on some hosts.
  ["::ffff:0:0:0", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
];

const blocked = new BlockList();
for (const [network, prefix] of BLOCKED_V4) {
  blocked.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of BLOCKED_V6) {
  blocked.addSubnet(network, prefix, "ipv6");
}

/** Expands an IPv6 address to eight 16-bit groups. */
function groupsOf(address: string): number[] | undefined {
  const [head = "", tail] = address.split("::");
  const parse = (part: string) => (part === "" ? [] : part.split(":"));
  const headParts = parse(head);
  const tailParts = tail === undefined ? [] : parse(tail);
  const last = tailParts.at(-1) ?? headParts.at(-1) ?? "";
  if (isIPv4(last)) {
    return undefined;
  }
  const missing = 8 - headParts.length - tailParts.length;
  const parts = [...headParts, ...Array<string>(Math.max(0, missing)).fill("0"), ...tailParts];
  return parts.map((part) => Number.parseInt(part, 16));
}

const MAPPED_PREFIX = "0,0,0,0,0,65535";
const NAT64_PREFIX = "100,65435,0,0,0,0";
const DOTTED_EMBEDDED = /^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/;

/** The IPv4 address carried inside an IPv6 one (mapped ::ffff:0:0/96, NAT64 64:ff9b::/96), if any. */
function embeddedV4(address: string): string | undefined {
  const lower = address.toLowerCase();
  const dotted = DOTTED_EMBEDDED.exec(lower)?.[1];
  if (dotted !== undefined) {
    return dotted;
  }
  const groups = groupsOf(lower);
  const prefix = groups?.slice(0, 6).join(",");
  if (groups === undefined || (prefix !== MAPPED_PREFIX && prefix !== NAT64_PREFIX)) {
    return undefined;
  }
  const [high = 0, low = 0] = groups.slice(6);
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".");
}

/** True only for a literal IP address that is publicly routable. Anything unparseable is refused. */
export function isPublicAddress(address: string): boolean {
  if (isIPv4(address)) {
    return !blocked.check(address, "ipv4");
  }
  if (!isIPv6(address)) {
    return false;
  }
  const inner = embeddedV4(address);
  if (inner !== undefined) {
    return isPublicAddress(inner);
  }
  return !blocked.check(address, "ipv6");
}
