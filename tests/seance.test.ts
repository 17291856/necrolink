/**
 * Tests for GET /api/seance (task 6.1). CDX responses are mocked.
 * Requirements: 3.1, 3.3–3.9, 12.8
 */
import { GET } from '../app/api/seance/route';
import { __clearCdxCache } from '../lib/wayback';

function cdxResponse(status: number, body?: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  };
}

function seance(url?: string) {
  const qs = url === undefined ? '' : `?url=${encodeURIComponent(url)}`;
  return GET(new Request(`http://localhost/api/seance${qs}`));
}

describe('GET /api/seance', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);
    __clearCdxCache();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('empty snapshot list → no-snapshots', async () => {
    mockFetch.mockResolvedValue(cdxResponse(200, []));
    const res = await seance('http://never-archived.example/');
    expect(await res.json()).toEqual({ ok: false, reason: 'no-snapshots' });
  });

  it('header row only → no-snapshots', async () => {
    mockFetch.mockResolvedValue(cdxResponse(200, [['timestamp', 'length', 'original']]));
    const res = await seance('http://never-archived.example/');
    expect(await res.json()).toEqual({ ok: false, reason: 'no-snapshots' });
  });

  it('CDX unavailable after retry → cdx-unavailable', async () => {
    mockFetch.mockResolvedValue(cdxResponse(503));
    const promise = seance('http://www.dmoz.org/');
    await vi.runAllTimersAsync();
    const res = await promise;
    expect(await res.json()).toEqual({ ok: false, reason: 'cdx-unavailable' });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('normal list → sorted descending, selected === snapshots[0]', async () => {
    mockFetch.mockResolvedValue(
      cdxResponse(200, [
        ['timestamp', 'length', 'original'],
        ['20070110032113', '9000', 'http://www.dmoz.org/Regional/Asia/Taiwan/'],
        ['20170316101142', '15000', 'http://www.dmoz.org/Regional/Asia/Taiwan/'],
        ['20120601000000', '12000', 'http://www.dmoz.org/Regional/Asia/Taiwan/'],
      ]),
    );
    const res = await seance('http://www.dmoz.org/Regional/Asia/Taiwan/');
    const body = await res.json();

    expect(body.ok).toBe(true);
    const ts = body.data.snapshots.map((s: { timestamp: string }) => s.timestamp);
    expect(ts).toEqual(['20170316101142', '20120601000000', '20070110032113']);
    expect(body.data.selected).toEqual(body.data.snapshots[0]);
  });

  it('queries CDX with the normalized URL (tracking params stripped)', async () => {
    mockFetch.mockResolvedValue(cdxResponse(200, []));
    await seance('http://example.com/page?utm_source=x');
    const cdxUrl = String(mockFetch.mock.calls[0][0]);
    expect(cdxUrl).toContain(encodeURIComponent('http://example.com/page'));
    expect(cdxUrl).not.toContain('utm_source');
  });

  it('missing url → 400 missing-url, no fetch', async () => {
    const res = await seance();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, reason: 'missing-url' });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('dangerous scheme → 400, no fetch', async () => {
    const res = await seance('javascript:alert(1)');
    expect(res.status).toBe(400);
    expect((await res.json()).ok).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
