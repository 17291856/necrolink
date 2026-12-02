import type { ApiResult, Snapshot } from './types';

export type { Snapshot };

const USER_AGENT = 'Necrolink/1.0 (+https://github.com/necrolink)';
const CDX_TIMEOUT_MS = 20_000;
const SNAPSHOT_TIMEOUT_MS = 20_000;
const AVAILABLE_TIMEOUT_MS = 8_000;
const RETRY_DELAY_MS = 1_000;

// Module-level in-memory cache: key = `cdx:<url>`
const cdxCache = new Map<string, Snapshot[]>();
// Module-level availability cache: key = `avail:<url>`
const availabilityCache = new Map<string, Snapshot | null>();

function makeCacheKey(url: string): string {
  return `cdx:${url}`;
}

async function cdxRequest(url: string): Promise<Response> {
  const cdxUrl =
    `https://web.archive.org/cdx/search/cdx` +
    `?url=${encodeURIComponent(url)}` +
    `&output=json` +
    `&filter=statuscode:200` +
    `&collapse=timestamp:8` +
    `&limit=-300` + // negative = the LATEST 300; positive returns the oldest 300
    `&fl=timestamp,length,original`;
  return fetch(cdxUrl, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(CDX_TIMEOUT_MS),
  });
}

function parseRows(rows: unknown[][]): Snapshot[] {
  // rows[0] is the header row: ["timestamp","length","original"]
  // Skip it and map the rest
  return rows.slice(1).map((row) => ({
    timestamp: String(row[0]),
    length: Number(row[1]),
    url: String(row[2]),
  }));
}

/**
 * Fetch the CDX snapshot list for a URL from the Wayback Machine.
 * Results are sorted descending by timestamp and cached in memory.
 *
 * On HTTP 503/504: retries exactly once after 1 second.
 */
export async function fetchCdx(url: string): Promise<ApiResult<Snapshot[]>> {
  const cacheKey = makeCacheKey(url);

  // Return cached result if available
  const cached = cdxCache.get(cacheKey);
  if (cached) {
    return { ok: true, data: cached };
  }

  let res: Response;
  try {
    res = await cdxRequest(url);
  } catch {
    return { ok: false, reason: 'cdx-unavailable' };
  }

  // Retry once on 503 / 504
  if (res.status === 503 || res.status === 504) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    try {
      res = await cdxRequest(url);
    } catch {
      return { ok: false, reason: 'cdx-unavailable' };
    }
    if (res.status === 503 || res.status === 504) {
      return { ok: false, reason: 'cdx-unavailable' };
    }
  }

  if (!res.ok) {
    return { ok: false, reason: 'cdx-unavailable' };
  }

  let raw: unknown[][];
  try {
    raw = (await res.json()) as unknown[][];
  } catch {
    return { ok: false, reason: 'cdx-unavailable' };
  }

  if (!Array.isArray(raw) || raw.length === 0) {
    // No results (empty list or only header row)
    const snapshots: Snapshot[] = [];
    cdxCache.set(cacheKey, snapshots);
    return { ok: true, data: snapshots };
  }

  const snapshots = parseRows(raw);

  // Sort descending by timestamp (most recent first)
  snapshots.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  cdxCache.set(cacheKey, snapshots);
  return { ok: true, data: snapshots };
}

/**
 * Returns the cached CDX snapshot list for the given URL, or null if not cached.
 */
export function getCachedCdx(url: string): Snapshot[] | null {
  return cdxCache.get(makeCacheKey(url)) ?? null;
}

/**
 * Decode HTML bytes using charset from Content-Type header or meta tags.
 * Falls back to UTF-8 if no charset is found or the label is unknown.
 */
export function decodeHtml(bytes: Uint8Array, contentType: string | null): string {
  // Step 1: try to parse charset from Content-Type header
  let charset = parseCharsetFromContentType(contentType);

  // Step 2: scan meta tags in first 2048 bytes if no header charset
  if (!charset) {
    const preamble = new TextDecoder('latin1').decode(bytes.slice(0, 2048));
    charset = parseCharsetFromMeta(preamble);
  }

  // Step 3: fall back to utf-8
  if (!charset) {
    charset = 'utf-8';
  }

  // Step 4: decode with the resolved charset; fall back to utf-8 on unknown label
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

function parseCharsetFromContentType(contentType: string | null): string | null {
  if (!contentType) return null;
  const match = contentType.match(/charset\s*=\s*([^\s;,"']+)/i);
  return match ? match[1] : null;
}

function parseCharsetFromMeta(html: string): string | null {
  // <meta charset="..."> or <meta charset='...'>
  const simple = html.match(/<meta[^>]+charset\s*=\s*["']?([^"'\s;>]+)/i);
  if (simple) return simple[1];

  // <meta http-equiv="Content-Type" content="text/html; charset=...">
  const httpEquiv = html.match(
    /<meta[^>]+http-equiv\s*=\s*["']?content-type["']?[^>]+content\s*=\s*["']?[^"'>]*charset=([^"'\s;>]+)/i
  );
  if (httpEquiv) return httpEquiv[1];

  // Also try the reverse attribute order
  const httpEquivReverse = html.match(
    /<meta[^>]+content\s*=\s*["']?[^"'>]*charset=([^"'\s;>]+)[^>]+http-equiv\s*=\s*["']?content-type/i
  );
  if (httpEquivReverse) return httpEquivReverse[1];

  return null;
}

/**
 * Fetch the raw HTML of an archived snapshot from the Wayback Machine.
 * Uses the `id_` format to get the unmodified original HTML.
 * Charset-aware: decodes Big5/legacy pages correctly.
 */
export async function fetchSnapshot(
  timestamp: string,
  url: string,
  timeoutMs = SNAPSHOT_TIMEOUT_MS
): Promise<ApiResult<string>> {
  const snapshotUrl = `https://web.archive.org/web/${timestamp}id_/${url}`;
  const effectiveTimeout = Math.max(1, Math.floor(timeoutMs));

  try {
    const res = await fetch(snapshotUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(effectiveTimeout),
    });

    if (!res.ok) {
      return { ok: false, reason: 'fetch-failed' };
    }

    const html = decodeHtml(
      new Uint8Array(await res.arrayBuffer()),
      res.headers.get('content-type')
    );
    return { ok: true, data: html };
  } catch {
    return { ok: false, reason: 'fetch-failed' };
  }
}

interface AvailableApiResponse {
  archived_snapshots?: {
    closest?: {
      available?: boolean;
      url?: string;
      timestamp?: string;
      status?: string | number;
    };
  };
}

async function availableRequest(url: string): Promise<Response> {
  const endpoint = `https://archive.org/wayback/available?url=${encodeURIComponent(url)}`;
  return fetch(endpoint, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(AVAILABLE_TIMEOUT_MS),
  });
}

/**
 * Lightweight Wayback availability lookup for link autopsy.
 * Uses archive.org's `/wayback/available` endpoint with an 8 s timeout,
 * 1 retry on 503/504, and an in-memory cache.
 */
export async function findLatestSnapshot(url: string): Promise<ApiResult<Snapshot | null>> {
  const cacheKey = `avail:${url}`;
  if (availabilityCache.has(cacheKey)) {
    return { ok: true, data: availabilityCache.get(cacheKey) ?? null };
  }

  let res: Response;
  try {
    res = await availableRequest(url);
  } catch {
    return { ok: false, reason: 'cdx-unavailable' };
  }

  if (res.status === 503 || res.status === 504) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    try {
      res = await availableRequest(url);
    } catch {
      return { ok: false, reason: 'cdx-unavailable' };
    }
    if (res.status === 503 || res.status === 504) {
      return { ok: false, reason: 'cdx-unavailable' };
    }
  }

  if (!res.ok) {
    return { ok: false, reason: 'cdx-unavailable' };
  }

  let body: AvailableApiResponse;
  try {
    body = (await res.json()) as AvailableApiResponse;
  } catch {
    return { ok: false, reason: 'cdx-unavailable' };
  }

  const closest = body?.archived_snapshots?.closest;
  if (
    closest?.available === true &&
    typeof closest.timestamp === 'string' &&
    /^\d{14}$/.test(closest.timestamp) &&
    (!closest.status || String(closest.status) === '200')
  ) {
    const snapshot: Snapshot = {
      timestamp: closest.timestamp,
      url: typeof closest.url === 'string' && closest.url.length > 0 ? closest.url : url,
      length: 0,
    };
    availabilityCache.set(cacheKey, snapshot);
    return { ok: true, data: snapshot };
  }

  availabilityCache.set(cacheKey, null);
  return { ok: true, data: null };
}

/**
 * Clear the in-memory CDX and availability caches. For testing only.
 */
export function __clearCdxCache(): void {
  cdxCache.clear();
  availabilityCache.clear();
}
