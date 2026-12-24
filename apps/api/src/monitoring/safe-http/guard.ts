import { lookup } from 'node:dns/promises';
import ipaddr from 'ipaddr.js';

/**
 * SSRF target guard (spec §8.1 rules 1–3 and 9). Used by the API as a pre-check on monitor
 * create/update and, in Phase 3, by the safe HTTP client before every request and redirect.
 */

export const ALLOWED_PORTS = new Set(['', '80', '443', '8080', '8443']);

/** Cloud metadata endpoints. Blocked even when ALLOW_PRIVATE_TARGETS=true. */
const METADATA_ADDRESSES = new Set(['169.254.169.254', '100.100.100.200', 'fd00:ec2::254']);

/** IANA allocates IPv6 global unicast only from 2000::/3. */
const GLOBAL_UNICAST_V6 = ipaddr.parseCIDR('2000::/3') as [ipaddr.IPv6, number];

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

  const candidates = [ip, ...(ip.kind() === 'ipv6' ? embeddedIPv4(ip as ipaddr.IPv6) : [])];
  if (
    candidates.some(
      (c) => METADATA_ADDRESSES.has(c.toNormalizedString()) || METADATA_ADDRESSES.has(c.toString()),
    )
  ) {
    throw new BlockedTargetError(`address ${address} is a cloud metadata endpoint`);
  }
  if (allowPrivate) return;

  // Allow-list: only plain public unicast. Everything else (loopback, private, link-local,
  // unique-local, CGNAT, reserved, broadcast, multicast, 6to4, Teredo, NAT64, ...) is blocked.
  const range = ip.range();
  if (range !== 'unicast') {
    throw new BlockedTargetError(`address ${address} is in the ${range} range`);
  }
  // ipaddr.js calls every unlisted IPv6 address "unicast", including IPv4-compatible
  // `::a.b.c.d` (URL parsing turns `[::127.0.0.1]` into `[::7f00:1]`) and unallocated space.
  // Global unicast is only ever allocated from 2000::/3.
  if (ip.kind() === 'ipv6' && !ip.match(GLOBAL_UNICAST_V6)) {
    throw new BlockedTargetError(`address ${address} is outside global unicast (2000::/3)`);
  }
}

/**
 * IPv4 addresses carried inside an IPv6 address, so the metadata block (which applies even
 * with ALLOW_PRIVATE_TARGETS) also catches e.g. `::a9fe:a9fe` or `64:ff9b::a9fe:a9fe`:
 * IPv4-compatible (`::a.b.c.d`), SIIT (`::ffff:0:a.b.c.d`), NAT64 (`64:ff9b::/96`,
 * `64:ff9b:1::/48`), 6to4 (`2002:AABB:CCDD::`) and Teredo (server and de-obfuscated client).
 * (`::ffff:a.b.c.d` is already converted by the caller.) Without ALLOW_PRIVATE_TARGETS all of
 * these ranges are blocked anyway by the unicast allow-list.
 */
export function embeddedIPv4(ip: ipaddr.IPv6): ipaddr.IPv4[] {
  const p = ip.parts;
  const v4 = (hi: number, lo: number) => new ipaddr.IPv4([hi >> 8, hi & 0xff, lo >> 8, lo & 0xff]);
  const zero = (from: number, to: number) => p.slice(from, to).every((x) => x === 0);
  const out: ipaddr.IPv4[] = [];
  if (zero(0, 6)) out.push(v4(p[6]!, p[7]!)); // ::a.b.c.d
  if (zero(0, 4) && p[4] === 0xffff && p[5] === 0) out.push(v4(p[6]!, p[7]!)); // ::ffff:0:a.b.c.d
  if (p[0] === 0x64 && p[1] === 0xff9b && (zero(2, 6) || p[2] === 1)) out.push(v4(p[6]!, p[7]!));
  if (p[0] === 0x2002) out.push(v4(p[1]!, p[2]!)); // 6to4
  if (p[0] === 0x2001 && p[1] === 0) {
    out.push(v4(p[2]!, p[3]!)); // Teredo server
    out.push(v4(p[6]! ^ 0xffff, p[7]! ^ 0xffff)); // Teredo client (obfuscated)
  }
  return out;
}
