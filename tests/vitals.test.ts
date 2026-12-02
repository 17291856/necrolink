/**
 * Tests for lib/vitals.ts — classifyVitals()
 * Aligns with docs/demo-urls.md fixture table.
 * All network calls (fetch + dns.promises.lookup) are mocked.
 * Requirements: 2.1–2.11, 8.2, 8.3, 12.5, 12.6
 */

import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import dns from 'node:dns/promises';
import type { LookupAddress } from 'node:dns';

// We spy on global fetch before importing the module under test

// Helper to build a minimal Response-like object compatible with the global fetch mock.
function makeResponse(status: number, headers: Record<string, string> = {}): Response {
  return new Response(null, {
    status,
    headers: new Headers(headers),
  });
}

// DNS lookup mock helper - returns a public IP array (isSsrfBlocked uses { all: true })
function mockDnsOk(address = '93.184.216.34', family = 4) {
  vi.spyOn(dns, 'lookup').mockResolvedValue([{ address, family }] as unknown as LookupAddress);
}

// The REAL shape Node's fetch (undici) throws on DNS failure: the code is on err.cause.
function undiciError(code: string) {
  return new TypeError('fetch failed', {
    cause: Object.assign(new Error(`getaddrinfo ${code} x`), { code }),
  });
}

function mockDnsEnotfound() {
  const err = Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
  vi.spyOn(dns, 'lookup').mockRejectedValue(err);
}

describe('classifyVitals', () => {
  // Import after setting up mocks so module-level code picks them up.
  // We use a dynamic import inside each test group to allow vi.mock to work correctly.

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Case 1: DNS dead — ENOTFOUND
  it('DNS ENOTFOUND → dead(dns)', async () => {
    mockDnsEnotfound();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(undiciError('ENOTFOUND')));

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://www.dmoz.org/');
    expect(result).toEqual({ ok: true, data: { status: 'dead', reason: 'dns' } });
  });

  // Case 2: HTTP 404
  it('HTTP 404 → dead(http-404)', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse(404)));

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://blog.yam.com/');
    expect(result).toEqual({ ok: true, data: { status: 'dead', reason: 'http-404' } });
  });

  // Case 3: HTTP 410
  it('HTTP 410 → dead(http-410)', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse(410)));

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://example.com/gone');
    expect(result).toEqual({ ok: true, data: { status: 'dead', reason: 'http-410' } });
  });

  // Case 4: HTTP 500
  it('HTTP 500 → dead(http-500)', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse(500)));

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://example.com/error');
    expect(result).toEqual({ ok: true, data: { status: 'dead', reason: 'http-500' } });
  });

  // Case 5: Soft-dead redirect — different domain, path is '/'
  // http://www.wretch.cc/blog/ → 301 → http://tw.yahoo.com/
  it('soft-dead redirect to different domain homepage → dead(soft-dead)', async () => {
    mockDnsOk();
    // First call: 301 to yahoo; second call (following redirect): return 200
    // But classifyVitals detects cross-domain + '/' path before fetching the destination
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(makeResponse(301, { location: 'http://tw.yahoo.com/' }))
      .mockResolvedValue(makeResponse(200))
    );

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://www.wretch.cc/blog/');
    expect(result).toEqual({ ok: true, data: { status: 'dead', reason: 'soft-dead' } });
  });

  // Case 5b: geocities → yahoo soft-dead (from demo-urls.md)
  it('geocities → yahoo.com/ → dead(soft-dead)', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(makeResponse(301, { location: 'https://www.yahoo.com/' }))
      .mockResolvedValue(makeResponse(200))
    );

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://www.geocities.com/SiliconValley/');
    expect(result).toEqual({ ok: true, data: { status: 'dead', reason: 'soft-dead' } });
  });

  // Case 6: Same-domain redirect (http → https) → alive
  // http://www.plurk.com/ → 301 → https://www.plurk.com/
  it('same-domain http→https redirect → alive', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(makeResponse(301, { location: 'https://www.plurk.com/' }))
      .mockResolvedValue(makeResponse(200))
    );

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://www.plurk.com/');
    expect(result).toEqual({ ok: true, data: { status: 'alive', finalUrl: 'https://www.plurk.com/' } });
  });

  // Case 7: 403 (bot-blocked) → unknown
  // http://www.webs-tv.net/ returns 403
  it('HTTP 403 → unknown', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse(403)));

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://www.webs-tv.net/');
    expect(result).toEqual({ ok: true, data: { status: 'unknown' } });
  });

  // Case 8: HTTP 200 → alive
  it('HTTP 200 → alive', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse(200)));

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://example.com/');
    expect(result).toEqual({ ok: true, data: { status: 'alive', finalUrl: 'http://example.com' } });
  });

  // Case 9: SSRF blocked — private IP literal in URL
  it('SSRF blocked (private IP) → { ok: false, reason: ssrf-blocked }', async () => {
    // Use a private IP literal directly — isSsrfBlocked checks without DNS
    vi.stubGlobal('fetch', vi.fn()); // should not be called

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://192.168.1.1/');
    expect(result).toEqual({ ok: false, reason: 'ssrf-blocked' });
  });

  // Case 10: Redirect loop — > 5 hops
  it('redirect loop (> 5 hops) → dead(redirect-loop)', async () => {
    mockDnsOk();
    // Always redirect to a new URL that increments a counter
    // Use the same hostname so we avoid soft-dead and keep looping
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      makeResponse(301, { location: 'http://loop.example.com/redirect' })
    ));

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://loop.example.com/start');
    expect(result).toEqual({ ok: true, data: { status: 'dead', reason: 'redirect-loop' } });
  });

  // Case 11: Same-domain redirect to different path → still alive (google.com/reader → /reader/about/)
  it('same-domain redirect to different path → alive', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(makeResponse(301, { location: 'https://www.google.com/reader/about/' }))
      .mockResolvedValue(makeResponse(200))
    );

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://www.google.com/reader/');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.status).toBe('alive');
    }
  });

  // Case 12: HTTP 429 → unknown
  it('HTTP 429 → unknown', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse(429)));

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://example.com/rate-limited');
    expect(result).toEqual({ ok: true, data: { status: 'unknown' } });
  });

  // Case 13: Timeout (AbortError)
  it('AbortError timeout → dead(timeout)', async () => {
    mockDnsOk();
    // DOMException('...', 'AbortError') already has name === 'AbortError' via the constructor
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(
      new DOMException('The operation was aborted.', 'AbortError')
    ));

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://slow.example.com/');
    expect(result).toEqual({ ok: true, data: { status: 'dead', reason: 'timeout' } });
  });

  // Case 14: altavista → search.yahoo.com (search URL) → soft-dead
  it('redirect to search page on different domain → dead(soft-dead)', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(makeResponse(301, { location: 'https://search.yahoo.com/?fr=altavista' }))
      .mockResolvedValue(makeResponse(200))
    );

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://www.altavista.com/');
    expect(result).toEqual({ ok: true, data: { status: 'dead', reason: 'soft-dead' } });
  });

  // Real undici error shapes (found live: DMOZ/xuite came back 'fetch-failed')
  it('undici EAI_AGAIN (code on err.cause) → dead(dns), no GET retry', async () => {
    mockDnsOk();
    const fetchMock = vi.fn().mockRejectedValue(undiciError('EAI_AGAIN'));
    vi.stubGlobal('fetch', fetchMock);

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://www.xuite.net/');
    expect(result).toEqual({ ok: true, data: { status: 'dead', reason: 'dns' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('HEAD timeout → dead(timeout) without a GET retry', async () => {
    mockDnsOk();
    const fetchMock = vi.fn().mockRejectedValue(
      new DOMException('The operation was aborted.', 'AbortError')
    );
    vi.stubGlobal('fetch', fetchMock);

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://slow.example.com/');
    expect(result).toEqual({ ok: true, data: { status: 'dead', reason: 'timeout' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('other connection error on HEAD → retries with GET', async () => {
    mockDnsOk();
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(undiciError('ECONNRESET'))
      .mockResolvedValue(makeResponse(200));
    vi.stubGlobal('fetch', fetchMock);

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://flaky.example.com/');
    expect(result).toEqual({ ok: true, data: { status: 'alive', finalUrl: 'http://flaky.example.com' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('HTTP 204 → alive (any 2xx)', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(makeResponse(204)));

    const { classifyVitals } = await import('../lib/vitals.js');
    const result = await classifyVitals('http://example.com/empty');
    expect(result.ok && result.data.status).toBe('alive');
  });
});
