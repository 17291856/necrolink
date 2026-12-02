import dns from 'node:dns';
import { BlockList } from 'node:net';
import type { NormalizeResult } from './types.js';

// Matches any URI with a proper scheme like ftp://, file://, HTTP://, etc.
const HAS_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.\-]*:\/\//i;

// Dangerous schemes to reject immediately (before URL parsing)
const DANGEROUS_SCHEMES = /^(javascript|data|vbscript|file|mailto):/i;

// Build block list once at module load
const SSRF_BLOCK_LIST = new BlockList();
// IPv4 ranges
SSRF_BLOCK_LIST.addSubnet('0.0.0.0',     8,  'ipv4'); // this-network
SSRF_BLOCK_LIST.addSubnet('10.0.0.0',    8,  'ipv4'); // private class A
SSRF_BLOCK_LIST.addSubnet('100.64.0.0',  10, 'ipv4'); // CGNAT
SSRF_BLOCK_LIST.addSubnet('127.0.0.0',   8,  'ipv4'); // loopback
SSRF_BLOCK_LIST.addSubnet('169.254.0.0', 16, 'ipv4'); // link-local / AWS metadata
SSRF_BLOCK_LIST.addSubnet('172.16.0.0',  12, 'ipv4'); // private class B
SSRF_BLOCK_LIST.addSubnet('192.168.0.0', 16, 'ipv4'); // private class C
// IPv6 ranges
SSRF_BLOCK_LIST.addSubnet('::1',         128, 'ipv6'); // loopback
SSRF_BLOCK_LIST.addSubnet('::',          128, 'ipv6'); // unspecified
SSRF_BLOCK_LIST.addSubnet('fc00::',      7,   'ipv6'); // unique-local (fc00::/7 covers fd00:: too)
SSRF_BLOCK_LIST.addSubnet('fe80::',      10,  'ipv6'); // link-local

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'fbclid',
  'gclid',
]);

export function normalizeUrl(input: string): NormalizeResult {
  if (!input || typeof input !== 'string') {
    return { ok: false, reason: 'invalid-url' };
  }

  const trimmed = input.trim();

  // Reject dangerous schemes before anything else
  if (DANGEROUS_SCHEMES.test(trimmed)) {
    return { ok: false, reason: 'invalid-scheme' };
  }

  // If input already carries ANY scheme (e.g. ftp://, HTTP://), parse it as-is.
  // Otherwise prepend http:// (handles "example.com", "localhost:3000", "example.com:8080/path")
  const withScheme = HAS_SCHEME.test(trimmed) ? trimmed : `http://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, reason: 'invalid-url' };
  }

  // Only http/https allowed
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'invalid-scheme' };
  }

  // Strip tracking parameters
  for (const key of TRACKING_PARAMS) {
    parsed.searchParams.delete(key);
  }

  // Normalize root-only trailing slash: strip if pathname is '/' and no search/hash
  let url = parsed.toString();
  if (
    parsed.pathname === '/' &&
    parsed.search === '' &&
    parsed.hash === ''
  ) {
    // Remove trailing slash from origin
    url = parsed.origin;
  }

  return { ok: true, url };
}

export async function isSsrfBlocked(hostname: string): Promise<boolean> {
  // Strip [ ] brackets that URL.hostname keeps around bare IPv6 literals
  const bare = hostname.replace(/^\[|\]$/g, '');

  try {
    const entries = await dns.promises.lookup(bare, { all: true });
    for (const { address, family } of entries) {
      const type = family === 4 ? 'ipv4' : 'ipv6';
      if (SSRF_BLOCK_LIST.check(address, type)) return true;

      // Handle IPv4-mapped IPv6 (::ffff:x.x.x.x)
      if (family === 6) {
        const ipv4Mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
        if (ipv4Mapped && SSRF_BLOCK_LIST.check(ipv4Mapped[1], 'ipv4')) return true;
      }
    }
    return false;
  } catch {
    // DNS lookup failure — vitals checker handles this separately
    return false;
  }
}
