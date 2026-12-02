import * as fc from 'fast-check';
import { normalizeUrl, isSsrfBlocked } from '../lib/url.js';

const TRACKING_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'fbclid',
  'gclid',
] as const;

/**
 * Property 1: URL normalization is idempotent
 * Validates: Requirements 1.7, 12.1
 *
 * normalize(normalize(u)).url === normalize(u).url for fc.webUrl() inputs
 */
it('Property 1 — normalization is idempotent (100 runs)', () => {
  fc.assert(
    fc.property(fc.webUrl(), (url) => {
      const first = normalizeUrl(url);
      if (!first.ok) return; // skip invalid inputs

      const second = normalizeUrl(first.url);
      if (!second.ok) {
        throw new Error(
          `Second normalization failed for "${first.url}" (original: "${url}"): ${second.reason}`
        );
      }
      if (first.url !== second.url) {
        throw new Error(
          `Not idempotent: normalize("${url}") = "${first.url}", normalize("${first.url}") = "${second.url}"`
        );
      }
    }),
    { numRuns: 100 }
  );
});

/**
 * Property 2: Normalized URLs are themselves valid URLs
 * Validates: Requirements 1.1, 1.3, 1.4, 1.6, 12.2
 *
 * new URL(result.url) does not throw for any normalized output
 */
it('Property 2 — normalized output is a valid URL (100 runs)', () => {
  fc.assert(
    fc.property(fc.webUrl(), (url) => {
      const result = normalizeUrl(url);
      if (!result.ok) return; // skip inputs that fail normalization

      let parsed: URL;
      try {
        parsed = new URL(result.url);
      } catch (err) {
        throw new Error(
          `Normalized URL "${result.url}" (from "${url}") is not parseable: ${err}`
        );
      }

      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(
          `Normalized URL "${result.url}" has unexpected scheme: ${parsed.protocol}`
        );
      }
    }),
    { numRuns: 100 }
  );
});

/**
 * Property 3: Tracking parameters are stripped from all valid URLs
 * Validates: Requirements 1.2, 12.1
 *
 * Inject any subset of tracking keys into fc.webUrl() and assert none appear in normalized output
 */
it('Property 3 — tracking parameters are stripped (100 runs)', () => {
  // Generator: a webUrl plus a non-empty subset of tracking keys with arbitrary values
  const trackingSubsetArb = fc
    .subarray(TRACKING_KEYS as unknown as string[], { minLength: 1 })
    .chain((keys) =>
      fc
        .tuple(
          ...keys.map(() => fc.string({ minLength: 1, maxLength: 20 }))
        )
        .map((values) => keys.map((k, i) => [k, values[i]] as [string, string]))
    );

  fc.assert(
    fc.property(fc.webUrl(), trackingSubsetArb, (baseUrl, trackingPairs) => {
      // Inject tracking params into the URL
      let withTracking: URL;
      try {
        withTracking = new URL(baseUrl);
      } catch {
        return; // skip unparseable base URLs (shouldn't happen with fc.webUrl())
      }

      for (const [key, value] of trackingPairs) {
        withTracking.searchParams.set(key, value);
      }

      const result = normalizeUrl(withTracking.toString());
      if (!result.ok) return; // skip

      // Check no tracking key appears in the normalized URL's search params
      let normalizedParsed: URL;
      try {
        normalizedParsed = new URL(result.url);
      } catch {
        return;
      }

      for (const [key] of trackingPairs) {
        if (normalizedParsed.searchParams.has(key)) {
          throw new Error(
            `Tracking param "${key}" still present in normalized URL "${result.url}"`
          );
        }
      }
    }),
    { numRuns: 100 }
  );
});

/**
 * Property 1b: Non-http/https schemes are always rejected
 */
it('Property 1b — non-http schemes are rejected (100 runs)', () => {
  fc.assert(
    fc.property(
      fc.constantFrom('ftp', 'file', 'gopher', 'ws', 'data'),
      fc.webUrl(),
      (badScheme, url) => {
        const withBadScheme = url.replace(/^https?:\/\//, `${badScheme}://`);
        const result = normalizeUrl(withBadScheme);
        if (result.ok) {
          throw new Error(
            `Expected invalid-scheme for "${withBadScheme}" but got ok:true url:"${result.url}"`
          );
        }
        if (result.reason !== 'invalid-scheme') {
          throw new Error(
            `Expected reason 'invalid-scheme' for "${withBadScheme}" but got "${result.reason}"`
          );
        }
      }
    ),
    { numRuns: 100 }
  );
});

describe('normalizeUrl — example tests', () => {
  it('prepends http:// for schemeless hostname', () => {
    expect(normalizeUrl('www.dmoz.org')).toEqual({ ok: true, url: 'http://www.dmoz.org' });
  });

  it('normalises HTTP://Example.com/ correctly', () => {
    expect(normalizeUrl('HTTP://Example.com/')).toEqual({ ok: true, url: 'http://example.com' });
  });

  it('preserves port and path for example.com:8080/a', () => {
    expect(normalizeUrl('example.com:8080/a')).toEqual({ ok: true, url: 'http://example.com:8080/a' });
  });

  it('converts IDN to punycode', () => {
    const r = normalizeUrl('http://例子.測試/');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.url).toMatch(/^http:\/\/xn--/);
    }
  });

  it('rejects ftp:// as invalid-scheme', () => {
    expect(normalizeUrl('ftp://example.com/x')).toEqual({ ok: false, reason: 'invalid-scheme' });
  });

  it('rejects file:/// as invalid-scheme', () => {
    expect(normalizeUrl('file:///etc/passwd')).toEqual({ ok: false, reason: 'invalid-scheme' });
  });
});

describe('isSsrfBlocked — IP literal tests (no network required)', () => {
  it.each([
    ['127.0.0.1'],
    ['0.0.0.0'],
    ['::1'],
    ['[::1]'],
    ['::ffff:127.0.0.1'],
    ['fd00:ec2::254'],
    ['169.254.169.254'],
    ['10.1.2.3'],
  ])('blocks %s', async (host) => {
    expect(await isSsrfBlocked(host)).toBe(true);
  });

  it.each([
    ['8.8.8.8'],
    ['2001:4860:4860::8888'],
  ])('allows %s', async (host) => {
    expect(await isSsrfBlocked(host)).toBe(false);
  });
});
