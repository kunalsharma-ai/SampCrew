/**
 * Office network check for attendance (29 December 2026). A company lists the public addresses its offices reach the
 * internet from (single IPv4 or IPv6 addresses, or CIDR ranges such as 203.0.113.0/24 or 2001:db8:42::/48), company-wide
 * on the attendance Rules page and per office on the Office locations page. A live web or phone check-in from one of
 * them is a second sign, besides the location, that the person was at the office.
 *
 * How it combines with the location (combineWithNetwork):
 *  - A verified location always wins: it is more exact than a network (a geofence says which building, a network only
 *    which router, and a VPN can carry an office address home).
 *  - A location that is missing, refused, timed out or too vague is settled as office when the address is an office
 *    network. The punch shows "Office network" as the sign used.
 *  - Any other network never makes a punch "home" on its own: phones on mobile data, guest Wi-Fi and home routers all
 *    come from other addresses. The one exception is a company that switched location reading off altogether
 *    (registration choice "Off"): then the network is the only sign there is, as that choice promises.
 *  - A mock (faked) location stays unverified whatever the network, so HR still reviews it.
 *  - Punches queued offline on the phone are sent later from wherever the phone is then, so their address says nothing
 *    about where they were made and is not used.
 */

/** Parsed address: version and 32 or 128 bit value. */
interface ParsedIp { v: 4 | 6; n: bigint }

function parse4(s: string): bigint | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  let n = 0n;
  for (const part of m.slice(1)) {
    if (part.length > 1 && part.startsWith('0')) return null; // no octal-looking parts
    const x = Number(part);
    if (x > 255) return null;
    n = (n << 8n) | BigInt(x);
  }
  return n;
}

function parse6(input: string): bigint | null {
  let s = input.toLowerCase();
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone); // fe80::1%eth0
  if (!/^[0-9a-f:.]+$/.test(s) || !s.includes(':')) return null;
  // An embedded IPv4 tail (::ffff:203.0.113.5) becomes two groups.
  const lastColon = s.lastIndexOf(':');
  const tail = s.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parse4(tail);
    if (v4 === null) return null;
    s = `${s.slice(0, lastColon + 1)}${(v4 >> 16n).toString(16)}:${(v4 & 0xffffn).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...rest];
  let n = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    n = (n << 16n) | BigInt(parseInt(g, 16));
  }
  return n;
}

/** Parses an IPv4 or IPv6 address. An IPv4-mapped IPv6 address (::ffff:1.2.3.4) is read as the IPv4 address. */
export function parseIp(raw: string | null | undefined): ParsedIp | null {
  const s = (raw ?? '').trim().replace(/^\[|\]$/g, '');
  if (!s) return null;
  const v4 = parse4(s);
  if (v4 !== null) return { v: 4, n: v4 };
  const v6 = parse6(s);
  if (v6 === null) return null;
  if (v6 >> 32n === 0xffffn) return { v: 4, n: v6 & 0xffffffffn };
  return { v: 6, n: v6 };
}

/** The narrowest range allowed: wider ones would take in whole internet providers. */
export const MIN_PREFIX = { 4: 16, 6: 32 } as const;

/** A parsed office network: an address (full length prefix) or a CIDR range. */
export interface ParsedNetwork { v: 4 | 6; net: bigint; bits: number }

export function parseNetwork(raw: string): ParsedNetwork | null {
  const s = raw.trim();
  const slash = s.indexOf('/');
  const ip = parseIp(slash >= 0 ? s.slice(0, slash) : s);
  if (!ip) return null;
  const max = ip.v === 4 ? 32 : 128;
  let bits = max;
  if (slash >= 0) {
    const b = s.slice(slash + 1);
    if (!/^\d{1,3}$/.test(b)) return null;
    bits = Number(b);
    if (bits > max) return null;
    // ::ffff:203.0.113.0/120 is the IPv4 range /24.
    if (ip.v === 4 && s.includes(':')) bits -= 96;
    if (bits < 0) return null;
  }
  const width = BigInt(ip.v === 4 ? 32 : 128);
  const mask = bits === 0 ? 0n : ((1n << BigInt(bits)) - 1n) << (width - BigInt(bits));
  return { v: ip.v, net: ip.n & mask, bits };
}

/** Why an office network entry is refused, or null when it is fine. */
export function networkEntryError(raw: string): string | null {
  const n = parseNetwork(raw);
  if (!n) return 'Use an address such as 203.0.113.10 or 2001:db8::10, or a range such as 203.0.113.0/24 or 2001:db8:42::/48';
  if (n.bits < MIN_PREFIX[n.v]) return `A range this wide (/${n.bits}) covers a whole internet provider; use /${MIN_PREFIX[n.v]} or narrower`;
  return null;
}

/** Whether an address is inside an office network. */
export function ipInNetwork(ip: ParsedIp | null, net: ParsedNetwork | null): boolean {
  if (!ip || !net || ip.v !== net.v) return false;
  const width = BigInt(ip.v === 4 ? 32 : 128);
  const mask = net.bits === 0 ? 0n : ((1n << BigInt(net.bits)) - 1n) << (width - BigInt(net.bits));
  return (ip.n & mask) === net.net;
}

/** Whether an address is one of the office networks (exact address, or inside an IPv4 or IPv6 CIDR range). */
export function ipInOffice(ip: string | null | undefined, offices: readonly string[]): boolean {
  const a = parseIp(ip);
  if (!a || !offices.length) return false;
  return offices.some((o) => ipInNetwork(a, parseNetwork(o)));
}

/** An address written the short, standard way (IPv4-mapped IPv6 as plain IPv4), for display and comparison. */
export function canonicalIp(raw: string | null | undefined): string {
  const p = parseIp(raw);
  if (!p) return (raw ?? '').trim();
  if (p.v === 4) return [24n, 16n, 8n, 0n].map((s) => String((p.n >> s) & 0xffn)).join('.');
  const groups = Array.from({ length: 8 }, (_, i) => Number((p.n >> BigInt((7 - i) * 16)) & 0xffffn));
  // Longest run of zero groups (two or more) becomes ::
  let best = -1, bestLen = 1;
  for (let i = 0; i < 8;) {
    if (groups[i] !== 0) { i++; continue; }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen) { best = i; bestLen = j - i; }
    i = j;
  }
  const hex = groups.map((g) => g.toString(16));
  if (best < 0) return hex.join(':');
  return `${hex.slice(0, best).join(':')}::${hex.slice(best + bestLen).join(':')}`;
}

/** A network named for the punch badge: one of an office's own addresses, or the company list. */
export interface OfficeNetwork {
  /** The office (location) the network belongs to; null for the company-wide list. */
  placeId: string | null;
  placeName: string | null;
  entries: readonly string[];
}

export interface NetworkSignal {
  /** office: the address is an office network; other: it is not (says nothing about home, see the header). */
  match: 'office' | 'other';
  placeId: string | null;
  placeName: string | null;
}

/**
 * What the address of a live punch says. Null when there is nothing to compare (no office networks listed, no address,
 * or a punch that was not sent live). An office's own network is preferred over the company list, so the badge can
 * name the office.
 */
export function networkSignal(ip: string | null | undefined, networks: readonly OfficeNetwork[], opts: { live: boolean }): NetworkSignal | null {
  if (!opts.live) return null;
  const a = parseIp(ip);
  const listed = networks.filter((n) => n.entries.length);
  if (!a || !listed.length) return null;
  const hits = listed.filter((n) => n.entries.some((e) => ipInNetwork(a, parseNetwork(e))));
  const hit = hits.find((n) => n.placeId) ?? hits[0];
  return hit ? { match: 'office', placeId: hit.placeId, placeName: hit.placeName } : { match: 'other', placeId: null, placeName: null };
}
