import { fetchCdx, getCachedCdx, fetchSnapshot, decodeHtml, __clearCdxCache } from '../lib/wayback.js';

// Minimal CDX fixture: header row + one entry
const CDX_FIXTURE = [
  ['timestamp', 'length', 'original'],
  ['20230101120000', '1234', 'http://example.com/'],
];

// Two-entry fixture with older entry first (to test sort)
const CDX_FIXTURE_TWO = [
  ['timestamp', 'length', 'original'],
  ['20210101000000', '100', 'http://example.com/'],
  ['20230101120000', '200', 'http://example.com/'],
];

function makeCdxResponse(status: number, body?: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  };
}

// ─────────────────────────────────────────────────────────────
// fetchCdx – retry logic
// ─────────────────────────────────────────────────────────────

describe('fetchCdx – retry logic', () => {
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

  it('503 then valid → ok:true, fetch called twice', async () => {
    mockFetch
      .mockResolvedValueOnce(makeCdxResponse(503))
      .mockResolvedValueOnce(makeCdxResponse(200, CDX_FIXTURE));

    const promise = fetchCdx('http://example.com/');
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result).toEqual({
      ok: true,
      data: [{ timestamp: '20230101120000', length: 1234, url: 'http://example.com/' }],
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('503 twice → { ok: false, reason: "cdx-unavailable" }, fetch called twice', async () => {
    mockFetch
      .mockResolvedValueOnce(makeCdxResponse(503))
      .mockResolvedValueOnce(makeCdxResponse(503));

    const promise = fetchCdx('http://example.com/');
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result).toEqual({ ok: false, reason: 'cdx-unavailable' });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('404 → { ok: false, reason: "cdx-unavailable" }, fetch called once (no retry)', async () => {
    mockFetch.mockResolvedValueOnce(makeCdxResponse(404));

    const promise = fetchCdx('http://example.com/');
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result).toEqual({ ok: false, reason: 'cdx-unavailable' });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

// ─────────────────────────────────────────────────────────────
// fetchCdx – cache
// ─────────────────────────────────────────────────────────────

describe('fetchCdx – cache', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);
    __clearCdxCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('getCachedCdx returns null before any fetch', () => {
    expect(getCachedCdx('http://example.com/')).toBeNull();
  });

  it('after fetchCdx succeeds, getCachedCdx returns the list', async () => {
    mockFetch.mockResolvedValueOnce(makeCdxResponse(200, CDX_FIXTURE));

    await fetchCdx('http://example.com/');

    const cached = getCachedCdx('http://example.com/');
    expect(cached).toEqual([
      { timestamp: '20230101120000', length: 1234, url: 'http://example.com/' },
    ]);
  });

  it('second fetchCdx call for same URL → fetch called only once total', async () => {
    mockFetch.mockResolvedValueOnce(makeCdxResponse(200, CDX_FIXTURE));

    await fetchCdx('http://example.com/');
    await fetchCdx('http://example.com/');

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

// ─────────────────────────────────────────────────────────────
// fetchCdx – parsing
// ─────────────────────────────────────────────────────────────

describe('fetchCdx – parsing', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);
    __clearCdxCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('header row is skipped; results sorted newest-first', async () => {
    mockFetch.mockResolvedValueOnce(makeCdxResponse(200, CDX_FIXTURE_TWO));

    const result = await fetchCdx('http://example.com/');
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data).toHaveLength(2);
    expect(result.data[0].timestamp).toBe('20230101120000');
    expect(result.data[1].timestamp).toBe('20210101000000');
  });

  it('response is [] → ok:true with empty list', async () => {
    mockFetch.mockResolvedValueOnce(makeCdxResponse(200, []));

    const result = await fetchCdx('http://example.com/');
    expect(result).toEqual({ ok: true, data: [] });
  });
});

// ─────────────────────────────────────────────────────────────
// decodeHtml
// ─────────────────────────────────────────────────────────────

describe('decodeHtml', () => {
  it('Big5 bytes inside meta http-equiv Content-Type → decodes to 中文', () => {
    // Build the meta tag as ASCII bytes followed by Big5 bytes for 中文
    const metaTag = '<meta http-equiv="Content-Type" content="text/html; charset=big5">';
    const metaBytes = new TextEncoder().encode(metaTag); // ASCII-safe, same as latin1
    const big5Bytes = new Uint8Array([0xa4, 0xa4, 0xa4, 0xe5]); // 中文 in Big5

    const combined = new Uint8Array(metaBytes.length + big5Bytes.length);
    combined.set(metaBytes, 0);
    combined.set(big5Bytes, metaBytes.length);

    const result = decodeHtml(combined, null);
    expect(result).toContain('中文');
  });

  it('header charset wins over meta charset', () => {
    // Meta says big5, header says utf-8 — the UTF-8 encoded text should decode correctly
    const html = '<meta charset="big5"><p>hello</p>';
    const bytes = new TextEncoder().encode(html); // UTF-8 encoded
    const result = decodeHtml(bytes, 'text/html; charset=utf-8');
    expect(result).toContain('hello');
    // Should NOT have attempted big5 decoding (which would corrupt the UTF-8 text)
    expect(result).toContain('<meta charset="big5">');
  });

  it('no charset anywhere → utf-8 output', () => {
    const html = '<html><body>plain ascii</body></html>';
    const bytes = new TextEncoder().encode(html);
    const result = decodeHtml(bytes, null);
    expect(result).toBe(html);
  });

  it('unknown label "x-foo" → falls back to utf-8 without throwing', () => {
    const html = '<html>hello</html>';
    const bytes = new TextEncoder().encode(html);
    // Provide an unknown charset via content-type
    const result = decodeHtml(bytes, 'text/html; charset=x-foo');
    expect(result).toBe(html);
  });
});

// ─────────────────────────────────────────────────────────────
// fetchSnapshot
// ─────────────────────────────────────────────────────────────

describe('fetchSnapshot', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends User-Agent header and requests the correct archive URL', async () => {
    const buf = new TextEncoder().encode('<html>hello</html>').buffer as ArrayBuffer;
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: () => 'text/html; charset=utf-8' },
      arrayBuffer: () => Promise.resolve(buf),
    });

    const result = await fetchSnapshot('20230101120000', 'http://example.com/');

    expect(result).toEqual({ ok: true, data: '<html>hello</html>' });

    const [calledUrl, calledInit] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe('https://web.archive.org/web/20230101120000id_/http://example.com/');
    expect((calledInit.headers as Record<string, string>)['User-Agent']).toBe(
      'Necrolink/1.0 (+https://github.com/necrolink)'
    );
  });

  it('non-2xx → { ok: false, reason: "fetch-failed" }', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      headers: { get: () => null },
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
    });

    const result = await fetchSnapshot('20230101120000', 'http://example.com/');
    expect(result).toEqual({ ok: false, reason: 'fetch-failed' });
  });
});
