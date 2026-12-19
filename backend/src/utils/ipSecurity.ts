import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata',
]);

const BLOCKED_IPV4_CIDRS: ReadonlyArray<readonly [number, number]> = [
  [ipv4ToInt('0.0.0.0'), 8], // Current network / unspecified
  [ipv4ToInt('10.0.0.0'), 8], // Private RFC 1918
  [ipv4ToInt('100.64.0.0'), 10], // Carrier-grade NAT
  [ipv4ToInt('127.0.0.0'), 8], // Loopback
  [ipv4ToInt('169.254.0.0'), 16], // Link-local & cloud metadata
  [ipv4ToInt('172.16.0.0'), 12], // Private RFC 1918
  [ipv4ToInt('192.0.0.0'), 24], // IETF protocol assignments
  [ipv4ToInt('192.0.2.0'), 24], // TEST-NET-1
  [ipv4ToInt('192.88.99.0'), 24], // Deprecated 6to4 relay
  [ipv4ToInt('192.168.0.0'), 16], // Private RFC 1918
  [ipv4ToInt('198.18.0.0'), 15], // Benchmarking
  [ipv4ToInt('198.51.100.0'), 24], // TEST-NET-2
  [ipv4ToInt('203.0.113.0'), 24], // TEST-NET-3
  [ipv4ToInt('224.0.0.0'), 4], // Multicast
  [ipv4ToInt('240.0.0.0'), 4], // Reserved & broadcast
];

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    throw new Error(`Invalid IPv4 address: ${ip}`);
  }
  return (
    ((parts[0] ?? 0) << 24) |
    ((parts[1] ?? 0) << 16) |
    ((parts[2] ?? 0) << 8) |
    (parts[3] ?? 0)
  ) >>> 0;
}

function isInIpv4Cidr(ipInt: number, networkInt: number, prefixLength: number): boolean {
  const mask = prefixLength === 0 ? 0 : (0xffffffff << (32 - prefixLength)) >>> 0;
  return (ipInt & mask) === (networkInt & mask);
}

export function isBlockedIpv4(ip: string): boolean {
  const ipInt = ipv4ToInt(ip);
  return BLOCKED_IPV4_CIDRS.some(([network, prefix]) => isInIpv4Cidr(ipInt, network, prefix));
}

function expandIpv6(address: string): number[] | null {
  const withoutZone = address.split('%')[0] ?? address;
  const lowered = withoutZone.toLowerCase();

  // Normalize trailing IPv4 notation (e.g., ::ffff:127.0.0.1)
  let normalized = lowered;
  const lastColon = lowered.lastIndexOf(':');
  if (lastColon !== -1 && lowered.slice(lastColon + 1).includes('.')) {
    const ipv4Part = lowered.slice(lastColon + 1);
    if (net.isIPv4(ipv4Part)) {
      const octets = ipv4Part.split('.').map(Number);
      const hi = (((octets[0] ?? 0) << 8) | (octets[1] ?? 0)).toString(16);
      const lo = (((octets[2] ?? 0) << 8) | (octets[3] ?? 0)).toString(16);
      normalized = `${lowered.slice(0, lastColon)}:${hi}:${lo}`;
    } else {
      return null;
    }
  }

  const sides = normalized.split('::');
  if (sides.length > 2) {
    return null;
  }

  const left = sides[0] ? sides[0].split(':').filter(Boolean) : [];
  const right = sides.length === 2 && sides[1] ? sides[1].split(':').filter(Boolean) : [];

  if (sides.length === 1 && left.length !== 8) {
    return null;
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 0) {
    return null;
  }

  const groups = [...left, ...Array<string>(sides.length === 2 ? missing : 0).fill('0'), ...right];
  if (groups.length !== 8) {
    return null;
  }

  const values: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) {
      return null;
    }
    values.push(parseInt(group, 16));
  }
  return values;
}

export function isBlockedIpv6(address: string): boolean {
  const groups = expandIpv6(address);
  if (!groups) {
    return true;
  }

  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups;

  // Unspecified ::
  if (groups.every((g) => g === 0)) {
    return true;
  }
  // Loopback ::1
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 === 1) {
    return true;
  }
  // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::/96
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0)) {
    const embedded = `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
    return isBlockedIpv4(embedded);
  }
  // NAT64 well-known 64:ff9b::/96 and local-use 64:ff9b:1::/48
  if (g0 === 0x0064 && g1 === 0xff9b) {
    return true;
  }
  // Discard prefix 100::/64
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) {
    return true;
  }
  // Teredo 2001::/32
  if (g0 === 0x2001 && g1 === 0x0000) {
    return true;
  }
  // Documentation 2001:db8::/32
  if (g0 === 0x2001 && g1 === 0x0db8) {
    return true;
  }
  // 6to4 2002::/16
  if (g0 === 0x2002) {
    return true;
  }
  // Unique local fc00::/7
  if ((g0 & 0xfe00) === 0xfc00) {
    return true;
  }
  // Link-local fe80::/10
  if ((g0 & 0xffc0) === 0xfe80) {
    return true;
  }
  // Deprecated site-local fec0::/10
  if ((g0 & 0xffc0) === 0xfec0) {
    return true;
  }
  // Multicast ff00::/8
  if ((g0 & 0xff00) === 0xff00) {
    return true;
  }

  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const cleaned = ip.split('%')[0] ?? ip;
  const family = net.isIP(cleaned);
  if (family === 4) {
    return isBlockedIpv4(cleaned);
  }
  if (family === 6) {
    return isBlockedIpv6(cleaned);
  }
  return true;
}

export function stripIpv6Brackets(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

export function isBlockedHostname(hostname: string): boolean {
  const normalized = stripIpv6Brackets(hostname).toLowerCase().replace(/\.+$/, '');
  if (!normalized) {
    return true;
  }
  if (BLOCKED_HOSTNAMES.has(normalized)) {
    return true;
  }
  if (normalized.endsWith('.localhost') || normalized.endsWith('.local') || normalized.endsWith('.internal')) {
    return true;
  }
  return false;
}

export interface TargetValidationResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Validates URL syntax, protocol, embedded credentials, literal IP ranges,
 * and blocked hostnames without performing network DNS queries.
 */
export function validateUrlSyntaxAndStaticTarget(
  rawUrl: string,
  allowPrivateTargets: boolean,
): TargetValidationResult {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { allowed: false, reason: 'URL is not a valid absolute URL' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, reason: 'Only HTTP and HTTPS URLs are permitted' };
  }

  if (parsed.username || parsed.password) {
    return { allowed: false, reason: 'URLs containing embedded credentials are not permitted' };
  }

  if (allowPrivateTargets) {
    return { allowed: true };
  }

  const host = stripIpv6Brackets(parsed.hostname);
  if (isBlockedHostname(host)) {
    return { allowed: false, reason: `Target hostname "${host}" is blocked by security policy` };
  }

  if (net.isIP(host) !== 0 && isBlockedIpAddress(host)) {
    return { allowed: false, reason: `Target IP address "${host}" is in a restricted range` };
  }

  return { allowed: true };
}

/**
 * Resolves a hostname and verifies every returned address is safe.
 * Returns the validated records for connection pinning.
 */
export async function resolveAndValidateHost(
  hostname: string,
  allowPrivateTargets: boolean,
): Promise<Array<{ address: string; family: 4 | 6 }>> {
  const host = stripIpv6Brackets(hostname);

  const literalFamily = net.isIP(host);
  if (literalFamily === 4 || literalFamily === 6) {
    if (!allowPrivateTargets && isBlockedIpAddress(host)) {
      throw new SecurityBlockedError(`Target IP address "${host}" is in a restricted range`);
    }
    return [{ address: host, family: literalFamily }];
  }

  if (!allowPrivateTargets && isBlockedHostname(host)) {
    throw new SecurityBlockedError(`Target hostname "${host}" is blocked by security policy`);
  }

  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (records.length === 0) {
    throw new Error(`DNS lookup returned no addresses for "${host}"`);
  }

  const validated: Array<{ address: string; family: 4 | 6 }> = [];
  for (const record of records) {
    if (!allowPrivateTargets && isBlockedIpAddress(record.address)) {
      throw new SecurityBlockedError(
        `Resolved IP address "${record.address}" for "${host}" is in a restricted range`,
      );
    }
    validated.push({
      address: record.address,
      family: record.family === 6 ? 6 : 4,
    });
  }

  return validated;
}

export class SecurityBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecurityBlockedError';
    Object.setPrototypeOf(this, SecurityBlockedError.prototype);
  }
}
