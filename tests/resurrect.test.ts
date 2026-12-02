/**
 * Tests for lib/resurrect.ts and GET /api/resurrect (task 7.1).
 * Mocks ../lib/wayback so no live requests hit archive.org.
 * Requirements: 3.2, 4.7, 4.8, 4.9, 12.3
 */
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { Snapshot } from '../lib/types';

vi.mock('../lib/wayback', () => ({
  fetchSnapshot: vi.fn(),
  getCachedCdx: vi.fn(),
  fetchCdx: vi.fn(),
}));

import { fetchSnapshot, getCachedCdx, fetchCdx } from '../lib/wayback';
import { resurrectWithFallback, isValidTimestamp, parseTimestampToIso } from '../lib/resurrect';
import { GET } from '../app/api/resurrect/route';

const mockFetchSnapshot = vi.mocked(fetchSnapshot);
const mockGetCachedCdx = vi.mocked(getCachedCdx);
const mockFetchCdx = vi.mocked(fetchCdx);

const DMOZ_URL = 'http://www.dmoz.org/Regional/Asia/Taiwan/';
const SNAPSHOTS: Snapshot[] = [
  { timestamp: '20170316101142', url: DMOZ_URL, length: 15000 },
  { timestamp: '20170315090000', url: DMOZ_URL, length: 14000 },
  { timestamp: '20170314080000', url: DMOZ_URL, length: 13000 },
  { timestamp: '20170313070000', url: DMOZ_URL, length: 12000 },
];

const TINY_HTML = '<!doctype html><html><head><title>Redirect</title></head><body><p>Moved</p></body></html>';
const RICH_BODY = Array.from({ length: 45 }, (_, i) => `Archive content word${i}`).join(' ');
const RICH_HTML = `<!doctype html><html><head><title>DMOZ Taiwan</title></head><body><main><p>${RICH_BODY}</p><a href="https://example.org/link1">Ext</a></main></body></html>`;

describe('lib/resurrect helpers', () => {
  it('validates 14-digit timestamps', () => {
    expect(isValidTimestamp('20170316101142')).toBe(true);
    expect(isValidTimestamp('20170316')).toBe(false);
    expect(isValidTimestamp('2017031610114a')).toBe(false);
  });

  it('converts 14-digit timestamp to ISO-8601 UTC', () => {
    expect(parseTimestampToIso('20170316101142')).toBe('2017-03-16T10:11:42.000Z');
  });
});

describe('resurrectWithFallback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Task 7.1 required scenario
  it('falls back to second snapshot when first has < 200 chars and second has >= 200 chars', async () => {
    mockGetCachedCdx.mockReturnValue(SNAPSHOTS);
    mockFetchSnapshot
      .mockResolvedValueOnce({ ok: true, data: TINY_HTML })
      .mockResolvedValueOnce({ ok: true, data: RICH_HTML });

    const result = await resurrectWithFallback(DMOZ_URL, '20170316101142');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.timestamp).toBe('20170315090000');
      expect(result.data.extractedCharCount).toBeGreaterThanOrEqual(200);
      expect(result.data.archiveUrl).toBe(`https://web.archive.org/web/20170315090000/${DMOZ_URL}`);
      expect(result.data.snapshotDate).toBe('2017-03-15T09:00:00.000Z');
    }
    expect(mockFetchSnapshot).toHaveBeenCalledTimes(2);
    expect(mockFetchCdx).not.toHaveBeenCalled();
  });

  it('stops after 1 fetch when initial snapshot yields >= 200 chars', async () => {
    mockGetCachedCdx.mockReturnValue(SNAPSHOTS);
    mockFetchSnapshot.mockResolvedValueOnce({ ok: true, data: RICH_HTML });

    const result = await resurrectWithFallback(DMOZ_URL, '20170316101142');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.timestamp).toBe('20170316101142');
      expect(result.data.title).toBe('DMOZ Taiwan');
      expect(result.data.outboundLinks).toContain('https://example.org/link1');
    }
    expect(mockFetchSnapshot).toHaveBeenCalledTimes(1);
  });

  it('caps attempts at 3 and returns best sanitized raw fallback when all < 200 chars', async () => {
    const mediumTinyHtml = '<!doctype html><html><body><p>Slightly longer short text content.</p></body></html>';
    mockGetCachedCdx.mockReturnValue(SNAPSHOTS);
    mockFetchSnapshot
      .mockResolvedValueOnce({ ok: true, data: TINY_HTML })
      .mockResolvedValueOnce({ ok: true, data: mediumTinyHtml })
      .mockResolvedValueOnce({ ok: true, data: TINY_HTML });

    const result = await resurrectWithFallback(DMOZ_URL, '20170316101142');

    expect(mockFetchSnapshot).toHaveBeenCalledTimes(3);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.timestamp).toBe('20170315090000');
      expect(result.data.title).toBe('Untitled');
      expect(result.data.content).toContain('Slightly longer short text content.');
    }
  });

  it('warms CDX cache when cold (permalink path) and falls back if needed', async () => {
    mockGetCachedCdx.mockReturnValue(null);
    mockFetchCdx.mockResolvedValueOnce({ ok: true, data: SNAPSHOTS });
    mockFetchSnapshot
      .mockResolvedValueOnce({ ok: true, data: TINY_HTML })
      .mockResolvedValueOnce({ ok: true, data: RICH_HTML });

    const result = await resurrectWithFallback(DMOZ_URL, '20170316101142');

    expect(mockFetchCdx).toHaveBeenCalledWith(DMOZ_URL);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.timestamp).toBe('20170315090000');
    }
  });

  it('returns fetch-failed when all snapshot fetches fail', async () => {
    mockGetCachedCdx.mockReturnValue(SNAPSHOTS);
    mockFetchSnapshot.mockResolvedValue({ ok: false, reason: 'fetch-failed' });

    const result = await resurrectWithFallback(DMOZ_URL, '20170316101142');
    expect(result).toEqual({ ok: false, reason: 'fetch-failed' });
  });

  it('returns extract-failed when fetched snapshot has empty body', async () => {
    mockGetCachedCdx.mockReturnValue([SNAPSHOTS[0]]);
    mockFetchSnapshot.mockResolvedValueOnce({ ok: true, data: '<html><body><script>alert(1)</script></body></html>' });

    const result = await resurrectWithFallback(DMOZ_URL, '20170316101142');
    expect(result).toEqual({ ok: false, reason: 'extract-failed' });
  });
});

describe('GET /api/resurrect', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 400 when url is missing', async () => {
    const res = await GET(new Request('http://localhost/api/resurrect?ts=20170316101142'));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: 'missing-url' });
  });

  it('returns 400 when ts is missing', async () => {
    const res = await GET(new Request(`http://localhost/api/resurrect?url=${encodeURIComponent(DMOZ_URL)}`));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: 'missing-timestamp' });
  });

  it('returns 400 when ts is invalid', async () => {
    const res = await GET(
      new Request(`http://localhost/api/resurrect?url=${encodeURIComponent(DMOZ_URL)}&ts=bad`),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: 'invalid-timestamp' });
  });

  it('returns 400 on dangerous URL scheme', async () => {
    const res = await GET(
      new Request('http://localhost/api/resurrect?url=javascript:alert(1)&ts=20170316101142'),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).ok).toBe(false);
  });

  it('returns 200 ResurrectedPage on valid request', async () => {
    mockGetCachedCdx.mockReturnValue(SNAPSHOTS);
    mockFetchSnapshot.mockResolvedValueOnce({ ok: true, data: RICH_HTML });

    const res = await GET(
      new Request(`http://localhost/api/resurrect?url=${encodeURIComponent(DMOZ_URL)}&ts=20170316101142`),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.timestamp).toBe('20170316101142');
    expect(body.data.title).toBe('DMOZ Taiwan');
  });
});
