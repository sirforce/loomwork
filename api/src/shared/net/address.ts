/**
 * IP address classification for the outbound request guard.
 *
 * `isInternalAddress` answers "is this an address a caller-supplied URL must not reach": loopback, private,
 * link-local (cloud metadata lives there), carrier-grade NAT, unique-local, multicast, reserved and documentation
 * ranges, plus IPv6 forms that carry an IPv4 address (IPv4-mapped, NAT64, 6to4), which are judged by the IPv4
 * address inside.
 */
import { isIPv4, isIPv6 } from 'node:net';

/** 4 bytes for IPv4, 16 for IPv6; null when the text is not an IP address. */
export function parseIp(text: string): Uint8Array | null {
  const ip = text.replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  if (isIPv4(ip)) return Uint8Array.from(ip.split('.').map(Number));
  if (!isIPv6(ip)) return null;

  let head = ip;
  let tailV4: number[] | null = null;
  const lastColon = ip.lastIndexOf(':');
  const last = ip.slice(lastColon + 1);
  if (last.includes('.')) {
    if (!isIPv4(last)) return null;
    tailV4 = last.split('.').map(Number);
    // Keep the colon when it is half of a "::"
    head = ip.slice(0, lastColon) + (ip[lastColon - 1] === ':' ? ':' : '');
    if (head === '') return null;
  }
  const groupsWanted = tailV4 ? 6 : 8;
  const halves = head.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = groupsWanted - left.length - right.length;
  if (halves.length === 1 ? fill !== 0 : fill < 0) return null;
  const groups = [...left, ...Array<string>(halves.length === 2 ? fill : 0).fill('0'), ...right];

  const bytes = new Uint8Array(16);
  groups.forEach((g, i) => {
    const n = parseInt(g, 16);
    bytes[i * 2] = n >> 8;
    bytes[i * 2 + 1] = n & 0xff;
  });
  if (tailV4) bytes.set(tailV4, 12);
  return bytes;
}

export interface Cidr {
  bytes: Uint8Array;
  prefix: number;
}

/** `10.0.0.0/8`, `fd00::/8`, or a single address (`10.1.2.3`). Null when it is neither. */
export function parseCidr(text: string): Cidr | null {
  const [addr, len, extra] = text.trim().split('/');
  if (!addr || extra !== undefined) return null;
  const bytes = parseIp(addr);
  if (!bytes) return null;
  const max = bytes.length * 8;
  if (len === undefined) return { bytes, prefix: max };
  if (!/^\d{1,3}$/.test(len)) return null;
  const prefix = Number(len);
  return prefix <= max ? { bytes, prefix } : null;
}

function inRange(addr: Uint8Array, range: Uint8Array, prefix: number): boolean {
  if (addr.length !== range.length) return false;
  const whole = prefix >> 3;
  for (let i = 0; i < whole; i++) if (addr[i] !== range[i]) return false;
  const rest = prefix & 7;
  if (!rest) return true;
  const mask = (0xff << (8 - rest)) & 0xff;
  return (addr[whole]! & mask) === (range[whole]! & mask);
}

const v4 = (cidr: string): Cidr => parseCidr(cidr)!;
const v6 = v4;

const INTERNAL_V4: Cidr[] = [
  '0.0.0.0/8', // "this network"
  '10.0.0.0/8', // private
  '100.64.0.0/10', // carrier-grade NAT (also some cloud metadata services)
  '127.0.0.0/8', // loopback
  '169.254.0.0/16', // link-local, cloud metadata
  '172.16.0.0/12', // private
  '192.0.0.0/24', // IETF protocol assignments
  '192.0.2.0/24', // documentation
  '192.88.99.0/24', // 6to4 relay anycast
  '192.168.0.0/16', // private
  '198.18.0.0/15', // benchmarking
  '198.51.100.0/24', // documentation
  '203.0.113.0/24', // documentation
  '224.0.0.0/4', // multicast
  '240.0.0.0/4', // reserved, broadcast
].map(v4);

const INTERNAL_V6: Cidr[] = [
  '::/96', // unspecified, loopback, IPv4-compatible (deprecated)
  '64:ff9b:1::/48', // local-use NAT64
  '100::/64', // discard
  '2001::/32', // Teredo
  '2001:db8::/32', // documentation
  'fc00::/7', // unique local
  'fe80::/10', // link-local
  'fec0::/10', // site-local (deprecated)
  'ff00::/8', // multicast
].map(v6);

/** IPv6 ranges that carry an IPv4 address: [range, byte offset of the IPv4 address]. */
const EMBEDDED_V4: Array<[Cidr, number]> = [
  [v6('::ffff:0:0/96'), 12], // IPv4-mapped
  [v6('::ffff:0:0:0/96'), 12], // IPv4-translated
  [v6('64:ff9b::/96'), 12], // NAT64
  [v6('2002::/16'), 2], // 6to4
];

/** The IPv4 address inside an IPv6 address that carries one, else the address unchanged. */
export function unwrapEmbeddedV4(bytes: Uint8Array): Uint8Array {
  if (bytes.length !== 16) return bytes;
  for (const [range, offset] of EMBEDDED_V4) {
    if (inRange(bytes, range.bytes, range.prefix)) return bytes.slice(offset, offset + 4);
  }
  return bytes;
}

/** True for addresses on private, loopback, link-local, metadata, unique-local or otherwise reserved ranges. */
export function isInternalAddress(ip: string): boolean {
  const parsed = parseIp(ip);
  // Not an address at all: refuse rather than guess
  if (!parsed) return true;
  const bytes = unwrapEmbeddedV4(parsed);
  const ranges = bytes.length === 4 ? INTERNAL_V4 : INTERNAL_V6;
  return ranges.some((r) => inRange(bytes, r.bytes, r.prefix));
}

/** Whether an address is inside any of the given ranges (IPv4 rules also match IPv4 carried in IPv6). */
export function addressInCidrs(ip: string, cidrs: Cidr[]): boolean {
  const parsed = parseIp(ip);
  if (!parsed) return false;
  const unwrapped = unwrapEmbeddedV4(parsed);
  return cidrs.some((c) => inRange(parsed, c.bytes, c.prefix) || inRange(unwrapped, c.bytes, c.prefix));
}
