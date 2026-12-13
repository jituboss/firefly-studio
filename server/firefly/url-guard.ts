import 'server-only';
import { lookup as dnsLookup } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { isIP, type LookupFunction } from 'node:net';
import { getEnv } from '@/lib/env';

/**
 * §4.2 — SSRF controls for the user-supplied Firefly base URL.
 *
 * This is the primary security risk in the whole design: the user tells us a
 * URL and we make server-side requests to it. A full hardening pass is E23-01;
 * this is the subset M1 cannot ship without.
 */

export class UrlGuardError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'invalid_url'
      | 'bad_scheme'
      | 'insecure_http'
      | 'credentials_in_url'
      | 'dns_failure'
      | 'blocked_address',
  ) {
    super(message);
    this.name = 'UrlGuardError';
  }
}

/**
 * Normalise what a user pastes into a usable origin.
 * Accepts "firefly.example.com", "https://firefly.example.com/api/v1/",
 * "https://host/firefly/" and produces a base with no trailing slash and no
 * API suffix.
 */
export function normaliseBaseUrl(input: string): string {
  let raw = input.trim();
  if (!raw) throw new UrlGuardError('Enter your Firefly III address.', 'invalid_url');

  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)) raw = `https://${raw}`;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UrlGuardError('That does not look like a valid URL.', 'invalid_url');
  }

  if (url.username || url.password) {
    throw new UrlGuardError('Remove the username and password from the URL.', 'credentials_in_url');
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new UrlGuardError('Only http and https addresses are supported.', 'bad_scheme');
  }

  if (url.protocol === 'http:' && !getEnv().FIREFLY_ALLOW_INSECURE_HTTP) {
    throw new UrlGuardError(
      'This server only allows https connections. Set FIREFLY_ALLOW_INSECURE_HTTP=true to permit http.',
      'insecure_http',
    );
  }

  // Strip an API suffix the user may have copied from the docs.
  let path = url.pathname.replace(/\/+$/, '');
  path = path.replace(/\/api(\/v\d+)?$/, '');

  return `${url.protocol}//${url.host}${path}`;
}

/** Ranges that are blocked unconditionally, regardless of the private-network flag. */
function isAlwaysBlocked(address: string, family: number): boolean {
  if (family === 4) {
    const octets = address.split('.').map((part) => Number.parseInt(part, 10));
    const [a, b] = octets as [number, number, number, number];
    // Cloud instance metadata (AWS/GCP/Azure/DO all use 169.254.169.254).
    if (a === 169 && b === 254) return true;
    // "This network" and multicast/reserved.
    if (a === 0 || a >= 224) return true;
    return false;
  }
  const lower = address.toLowerCase();
  // IPv6 link-local and unique-local, plus the metadata alias.
  return (
    /^fe[89ab]/.test(lower) ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower === 'fd00:ec2::254'
  );
}

function isPrivate(address: string, family: number): boolean {
  if (family === 4) {
    const octets = address.split('.').map((part) => Number.parseInt(part, 10));
    const [a, b] = octets as [number, number, number, number];
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  const lower = address.toLowerCase();
  return (
    lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || /^fe[89ab]/.test(lower)
  );
}

/** Expand an IPv6 literal to its eight 16-bit groups, or null if it is not one. */
function ipv6Groups(address: string): number[] | null {
  let text = address.split('%')[0] ?? '';
  const tail = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (tail) {
    const [a, b, c, d] = [tail[1], tail[2], tail[3], tail[4]].map(Number) as [
      number,
      number,
      number,
      number,
    ];
    text = `${text.slice(0, tail.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - rest.length : 0;
  if (fill < 0) return null;
  const groups = [...head, ...Array<string>(fill).fill('0'), ...rest].map((part) =>
    Number.parseInt(part, 16),
  );
  return groups.length === 8 && groups.every((group) => Number.isInteger(group)) ? groups : null;
}

/**
 * The address a request would REALLY reach.
 *
 * An IPv6 literal can carry an IPv4 address, and the kernel routes it to that
 * IPv4 host: `::ffff:127.0.0.1` is loopback, `::ffff:a9fe:a9fe` is the cloud
 * metadata service (URL parsing rewrites the dotted form to this hex form), and
 * NAT64 (`64:ff9b::/96`), 6to4 (`2002::/16`) and the deprecated IPv4-compatible
 * `::a.b.c.d` reach their embedded address the same way. The range checks below
 * only know IPv4 dotted quads and a few IPv6 prefixes, so every one of these
 * sailed past them. `::` is the unspecified address, which connects to the local
 * host on Linux, so it is treated as 0.0.0.0. `::1` is left alone: it is a real
 * IPv6 loopback, and `isPrivate` already knows it.
 */
function effectiveAddress(address: string, family: number): { address: string; family: number } {
  if (family !== 6) return { address, family };
  const g = ipv6Groups(address);
  if (!g) return { address, family };

  const quad = (high: number, low: number) => `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
  const zeros = (from: number, to: number) => g.slice(from, to).every((group) => group === 0);

  if (zeros(0, 8)) return { address: '0.0.0.0', family: 4 };
  if (zeros(0, 5) && g[5] === 0xffff) return { address: quad(g[6]!, g[7]!), family: 4 };
  if (g[0] === 0x64 && g[1] === 0xff9b && zeros(2, 6)) {
    return { address: quad(g[6]!, g[7]!), family: 4 };
  }
  if (g[0] === 0x2002) return { address: quad(g[1]!, g[2]!), family: 4 };
  if (zeros(0, 6) && (g[6] !== 0 || g[7]! > 1)) return { address: quad(g[6]!, g[7]!), family: 4 };
  return { address, family };
}

/** Refuse an address this server may not connect to. */
export function assertAddressAllowed(address: string, family: number): void {
  // Judge the address the connection would really reach.
  const effective = effectiveAddress(address, family);

  if (isAlwaysBlocked(effective.address, effective.family)) {
    throw new UrlGuardError('That address is not permitted.', 'blocked_address');
  }

  if (isPrivate(effective.address, effective.family) && !getEnv().FIREFLY_ALLOW_PRIVATE_NETWORKS) {
    throw new UrlGuardError(
      'That address is on a private network, which this server does not allow.',
      'blocked_address',
    );
  }
}

/**
 * The DNS lookup the connection itself uses. Checking here, not only before the
 * request, closes DNS rebinding: a name cannot answer differently between the
 * check and the connect because they are the same lookup.
 */
export const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 0);
    try {
      for (const { address, family } of addresses) assertAddressAllowed(address, family);
    } catch (refusal) {
      return callback(refusal as NodeJS.ErrnoException, '', 0);
    }
    if (options.all) return callback(null, addresses);
    const [first] = addresses;
    return callback(null, first!.address, first!.family);
  });
};

export interface ResolvedTarget {
  baseUrl: string;
  host: string;
  address: string;
  family: number;
}

/**
 * Resolve the host and validate the address, to refuse early with a clear
 * message. The connection itself must go through `guardedFetch`.
 */
export async function resolveAndCheck(baseUrl: string): Promise<ResolvedTarget> {
  const url = new URL(baseUrl);
  const host = url.hostname;

  let address: string;
  let family: number;

  // URL.hostname keeps the brackets on an IPv6 literal ("[::1]"), and isIP()
  // does not accept them — so without this every IPv6 literal fell past the
  // literal check into a DNS lookup that could only fail, and the guard
  // reported "could not resolve" for an address it should have refused by
  // rule. It failed closed, but for the wrong reason and with a message that
  // sent the user looking at their DNS. Found by the E23-01 suite.
  const literalHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  const literal = isIP(literalHost);
  if (literal) {
    address = literalHost;
    family = literal;
  } else {
    try {
      const result = await lookup(host);
      address = result.address;
      family = result.family;
    } catch {
      throw new UrlGuardError(`Could not resolve "${host}". Check the address.`, 'dns_failure');
    }
  }

  // The caller gets what was resolved; the connection is re-checked by `guardedFetch`.
  assertAddressAllowed(address, family);

  return { baseUrl, host, address, family };
}
