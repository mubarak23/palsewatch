import { lookup } from 'node:dns/promises';
import ipaddr from 'ipaddr.js';

/**
 * SSRF target guard (spec §8.1 rules 1–3 and 9). Used by the API as a pre-check on monitor
 * create/update and, in Phase 3, by the safe HTTP client before every request and redirect.
 */

export const ALLOWED_PORTS = new Set(['', '80', '443', '8080', '8443']);

/** Cloud metadata endpoints. Blocked even when ALLOW_PRIVATE_TARGETS=true. */
const METADATA_ADDRESSES = new Set(['169.254.169.254', '100.100.100.200', 'fd00:ec2::254']);

const BLOCKED_HOSTNAMES = new Set(['localhost', 'metadata.google.internal']);
const BLOCKED_SUFFIXES = ['.localhost', '.internal'];

/** The target is not allowed. `reason` is for logs; users see a generic message. */
export class BlockedTargetError extends Error {
  override readonly name = 'BlockedTargetError';
  constructor(readonly reason: string) {
    super(`Blocked target: ${reason}`);
  }
}

/** The hostname could not be resolved (ENOTFOUND, EAI_AGAIN, ...). */
export class TargetResolutionError extends Error {
  override readonly name = 'TargetResolutionError';
  constructor(
    readonly hostname: string,
    readonly code: string | undefined,
  ) {
    super(`Could not resolve ${hostname}${code ? ` (${code})` : ''}`);
  }
}

/** Resolves a hostname to every address it maps to. */
export type ResolveHost = (hostname: string) => Promise<string[]>;

export const resolveWithDns: ResolveHost = async (hostname) =>
  (await lookup(hostname, { all: true, verbatim: true })).map((a) => a.address);

export interface CheckTargetOptions {
  /** ALLOW_PRIVATE_TARGETS: skip private-range checks (metadata endpoints stay blocked). */
  allowPrivate: boolean;
  resolve?: ResolveHost;
  /** Test seam: ports to allow instead of ALLOWED_PORTS (local test servers use random ports). */
  allowedPorts?: ReadonlySet<string>;
}

export interface CheckedTarget {
  url: URL;
  /** Validated addresses; Phase 3 pins the connection to one of these (rule 4). */
  addresses: string[];
}

export async function checkTarget(
  rawUrl: string,
  { allowPrivate, resolve = resolveWithDns, allowedPorts = ALLOWED_PORTS }: CheckTargetOptions,
): Promise<CheckedTarget> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new BlockedTargetError('invalid URL');
  }

  // Rule 1: http(s) only, no userinfo.
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new BlockedTargetError(`protocol ${url.protocol} is not allowed`);
  }
  if (url.username || url.password) throw new BlockedTargetError('URL contains credentials');

  // Rule 2: standard ports only. (URL drops default ports, so 80/443 show up as ''.)
  if (!allowedPorts.has(url.port)) throw new BlockedTargetError(`port ${url.port} is not allowed`);

  // WHATWG URL parsing already normalizes decimal/octal/hex/short IPv4 forms to dotted quads.
  const hostname = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (!hostname) throw new BlockedTargetError('missing hostname');
  if (BLOCKED_HOSTNAMES.has(hostname) || BLOCKED_SUFFIXES.some((s) => hostname.endsWith(s))) {
    throw new BlockedTargetError(`hostname ${hostname} is not allowed`);
  }

  // Rule 3: every resolved address must be public.
  let addresses: string[];
  if (ipaddr.isValid(hostname)) {
    addresses = [hostname];
  } else {
    try {
      addresses = await resolve(hostname);
    } catch (err) {
      throw new TargetResolutionError(hostname, (err as NodeJS.ErrnoException).code);
    }
    if (addresses.length === 0) throw new TargetResolutionError(hostname, 'ENODATA');
  }

  for (const address of addresses) assertAddressAllowed(address, allowPrivate);
  return { url, addresses };
}

/** Throws if `address` is not a public unicast address (or is a metadata endpoint). */
export function assertAddressAllowed(address: string, allowPrivate: boolean): void {
  let ip: ipaddr.IPv4 | ipaddr.IPv6;
  try {
    ip = ipaddr.parse(address);
  } catch {
    throw new BlockedTargetError(`unparseable address ${address}`);
  }
  // Treat ::ffff:a.b.c.d exactly like a.b.c.d.
  if (ip.kind() === 'ipv6' && (ip as ipaddr.IPv6).isIPv4MappedAddress()) {
    ip = (ip as ipaddr.IPv6).toIPv4Address();
  }

  if (METADATA_ADDRESSES.has(ip.toNormalizedString()) || METADATA_ADDRESSES.has(ip.toString())) {
    throw new BlockedTargetError(`address ${address} is a cloud metadata endpoint`);
  }
  if (allowPrivate) return;

  // Allow-list: only plain public unicast. Everything else (loopback, private, link-local,
  // unique-local, CGNAT, reserved, broadcast, multicast, 6to4, Teredo, NAT64, ...) is blocked.
  const range = ip.range();
  if (range !== 'unicast') {
    throw new BlockedTargetError(`address ${address} is in the ${range} range`);
  }
}
