/**
 * Tests for lib/autopsy.ts and POST /api/autopsy (task 8.1 + Property 8).
 * All network calls (fetch + dns.promises.lookup) are mocked.
 * Requirements: 5.5–5.13, 8.4, 12.7
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import fc from 'fast-check';
import dns from 'node:dns/promises';
import type { LookupAddress } from 'node:dns';
import { checkLinks } from '../lib/autopsy';
import { __clearCdxCache } from '../lib/wayback';
import { POST } from '../app/api/autopsy/route';

function mockDnsOk(address = '93.184.216.34', family = 4) {
  vi.spyOn(dns, 'lookup').mockResolvedValue([{ address, family }] as unknown as LookupAddress);
}

function undiciError(code: string) {
  return new TypeError('fetch failed', {
    cause: Object.assign(new Error(`getaddrinfo ${code}`), { code }),
  });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('lib/autopsy — checkLinks (task 8.1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __clearCdxCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('alive: HTTP 200 → status alive', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 200 })));

    const results = await checkLinks(['https://example.org/ok']);
    expect(results).toEqual([{ url: 'https://example.org/ok', status: 'alive' }]);
  });

  it('unknown: HTTP 403 → status unknown', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 403 })));

    const results = await checkLinks(['https://botblock.example.org/']);
    expect(results).toEqual([{ url: 'https://botblock.example.org/', status: 'unknown' }]);
  });

  it('dead: ENOTFOUND + empty availability response → status dead', async () => {
    const dnsErr = Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
    vi.spyOn(dns, 'lookup').mockRejectedValue(dnsErr);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (input: string | URL) => {
        const u = String(input);
        if (u.startsWith('https://archive.org/wayback/available')) {
          return jsonResponse(200, { archived_snapshots: {} });
        }
        throw undiciError('ENOTFOUND');
      }),
    );

    const results = await checkLinks(['http://gone.example.invalid/page']);
    expect(results).toEqual([{ url: 'http://gone.example.invalid/page', status: 'dead' }]);
  });

  it('dead-with-archive: HTTP 404 + closest snapshot → status dead-with-archive with archiveUrl', async () => {
    mockDnsOk();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (input: string | URL) => {
        const u = String(input);
        if (u.startsWith('https://archive.org/wayback/available')) {
          return jsonResponse(200, {
            archived_snapshots: {
              closest: {
                available: true,
                url: 'http://web.archive.org/web/20170101000000/http://old.example.org/post',
                timestamp: '20170101000000',
                status: '200',
              },
            },
          });
        }
        return new Response(null, { status: 404 });
      }),
    );

    const results = await checkLinks(['http://old.example.org/post']);
    expect(results).toEqual([
      {
        url: 'http://old.example.org/post',
        status: 'dead-with-archive',
        archiveUrl: 'https://web.archive.org/web/20170101000000/http://old.example.org/post',
      },
    ]);
  });

  it('soft-dead cross-domain redirect → checks archive and returns dead-with-archive', async () => {
    mockDnsOk();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (input: string | URL) => {
        const u = String(input);
        if (u.startsWith('https://archive.org/wayback/available')) {
          return jsonResponse(200, {
            archived_snapshots: {
              closest: {
                available: true,
                timestamp: '20131210231814',
                status: '200',
              },
            },
          });
        }
        return new Response(null, {
          status: 301,
          headers: { location: 'http://tw.yahoo.com/' },
        });
      }),
    );

    const results = await checkLinks(['http://www.wretch.cc/blog/']);
    expect(results).toEqual([
      {
        url: 'http://www.wretch.cc/blog/',
        status: 'dead-with-archive',
        archiveUrl: 'https://web.archive.org/web/20131210231814/http://www.wretch.cc/blog/',
      },
    ]);
  });

  it('SSRF-blocked or unexpected exception maps that link to unknown without failing batch', async () => {
    vi.spyOn(dns, 'lookup').mockImplementation(async (host: string) => {
      if (host === '127.0.0.1' || host === 'localhost') {
        return [{ address: '127.0.0.1', family: 4 }] as unknown as LookupAddress;
      }
      return [{ address: '93.184.216.34', family: 4 }] as unknown as LookupAddress;
    });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 200 })));

    const results = await checkLinks(['http://127.0.0.1/admin', 'https://example.org/ok']);
    expect(results).toEqual([
      { url: 'http://127.0.0.1/admin', status: 'unknown' },
      { url: 'https://example.org/ok', status: 'alive' },
    ]);
  });

  it('enforces max 6 concurrent probes across a 10-link batch', async () => {
    mockDnsOk();
    let inFlight = 0;
    let peak = 0;
    const resolvers: Array<() => void> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            inFlight++;
            peak = Math.max(peak, inFlight);
            resolvers.push(() => {
              inFlight--;
              resolve(new Response(null, { status: 200 }));
            });
          }),
      ),
    );

    const urls = Array.from({ length: 10 }, (_, i) => `https://site${i}.example.org/`);
    const promise = checkLinks(urls);

    // Wait until first 6 probes are queued in fetch
    await vi.waitFor(() => {
      expect(resolvers.length).toBe(6);
    });
    expect(peak).toBeLessThanOrEqual(6);

    // Release first wave, wait for remaining 4
    while (resolvers.length > 0) {
      const batch = resolvers.splice(0, resolvers.length);
      batch.forEach((fn) => fn());
      await new Promise((r) => setTimeout(r, 5));
    }

    const results = await promise;
    expect(results).toHaveLength(10);
    expect(peak).toBe(6);
  });

  // Feature: necrolink, Property 8: Autopsy never classifies a 200-responding URL as dead
  it('Property 8 — 200 response always yields alive classification', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(null, { status: 200 })));

    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.webUrl({ withQueryParameters: false }), { minLength: 1, maxLength: 10 }),
        async (urls) => {
          const results = await checkLinks(urls, 'http://original-domain.com', '20170316101142');
          expect(results).toHaveLength(urls.length);
          for (const r of results) {
            expect(r.status).toBe('alive');
          }
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe('POST /api/autopsy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __clearCdxCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('rejects > 10 URLs with 400 too-many-urls', async () => {
    const urls = Array.from({ length: 11 }, (_, i) => `https://example${i}.org/`);
    const res = await POST(
      new Request('http://localhost/api/autopsy', {
        method: 'POST',
        body: JSON.stringify({ urls }),
      }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: 'too-many-urls' });
  });

  it('rejects malformed JSON with 400 invalid-request', async () => {
    const res = await POST(
      new Request('http://localhost/api/autopsy', {
        method: 'POST',
        body: '{bad json',
      }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: 'invalid-request' });
  });

  it('returns empty array for empty urls batch', async () => {
    const res = await POST(
      new Request('http://localhost/api/autopsy', {
        method: 'POST',
        body: JSON.stringify({ urls: [] }),
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, data: [] });
  });

  it('processes valid batch and returns AutopsyResult[]', async () => {
    mockDnsOk();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 200 })));

    const res = await POST(
      new Request('http://localhost/api/autopsy', {
        method: 'POST',
        body: JSON.stringify({
          urls: ['https://a.example.org/', 'https://b.example.org/'],
          originalUrl: 'http://www.dmoz.org/Regional/Asia/Taiwan/',
          timestamp: '20170316101142',
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      data: [
        { url: 'https://a.example.org/', status: 'alive' },
        { url: 'https://b.example.org/', status: 'alive' },
      ],
    });
  });
});
