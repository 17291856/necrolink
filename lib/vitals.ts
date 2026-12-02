import dns from 'node:dns/promises';
import { getDomain } from 'tldts';
import { normalizeUrl, isSsrfBlocked } from './url.js';
import type { ApiResult, VitalsResult } from './types.js';

const USER_AGENT = 'Necrolink/1.0 (+https://github.com/necrolink)';
const PROBE_TIMEOUT_MS = 8_000;
const MAX_REDIRECT_HOPS = 5;

/** Patterns that indicate a URL is a search page or bare homepage after a cross-domain redirect. */
const SOFT_DEAD_PATH_RE = /^\/?(search|find|query|q=|s=|\?[a-z]+=|\?q=)?$/i;

function isSoftDeadPath(pathname: string, search: string): boolean {
  // Path is '/' or empty with no search params → bare homepage
  if ((pathname === '/' || pathname === '') && search === '') return true;
  // Known search patterns
  if (/\/(search|find|query)(\/|$)/i.test(pathname)) return true;
  if (/[?&](q|query|search|s|p|k)=/i.test(search)) return true;
  return SOFT_DEAD_PATH_RE.test(pathname);
}

/**
 * Issue a single fetch with an AbortController timeout.
 * Returns the Response or throws on network/timeout errors.
 */
async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const DNS_ERROR_CODES = new Set(['ENOTFOUND', 'EAI_NONAME', 'EAI_AGAIN', 'ESERVFAIL']);

/**
 * Node's fetch (undici) throws TypeError('fetch failed') and puts the real
 * error code on err.cause.code, not err.code. Read both.
 */
function errorCode(err: unknown): string | undefined {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.cause?.code ?? e?.code;
}

function isAbortError(err: unknown): boolean {
  return (err as { name?: string } | null)?.name === 'AbortError'
    || (err as { name?: string } | null)?.name === 'TimeoutError';
}

/**
 * Probe a URL — first with HEAD, fall back to GET on 405/501 or connection errors.
 * Timeouts and DNS failures are NOT retried (that would double the wait).
 * Returns the Response (manual redirect — 3xx responses are returned as-is).
 */
async function probe(
  url: string,
  timeoutMs: number
): Promise<Response> {
  const baseOptions: RequestInit = {
    redirect: 'manual',
    headers: { 'User-Agent': USER_AGENT },
  };

  let headFailed = false;
  try {
    const res = await fetchWithTimeout(url, { ...baseOptions, method: 'HEAD' }, timeoutMs);
    // Retry with GET when server rejects HEAD
    if (res.status === 405 || res.status === 501) {
      headFailed = true;
      await res.body?.cancel();
    } else {
      return res;
    }
  } catch (err) {
    // Timeouts and DNS failures won't get better with GET — surface them now
    if (isAbortError(err) || DNS_ERROR_CODES.has(errorCode(err) ?? '')) throw err;
    // Other connection-level error from HEAD → retry with GET
    headFailed = true;
  }

  if (headFailed) {
    return fetchWithTimeout(url, { ...baseOptions, method: 'GET' }, timeoutMs);
  }

  // Unreachable, but TypeScript needs a return
  throw new Error('unreachable');
}

export async function classifyVitals(url: string): Promise<ApiResult<VitalsResult>> {
  // 1. Normalize
  const normalized = normalizeUrl(url);
  if (!normalized.ok) {
    return { ok: false, reason: normalized.reason };
  }
  const normalizedUrl = normalized.url;

  // 2. SSRF guard on the initial hostname
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(normalizedUrl);
  } catch {
    return { ok: false, reason: 'invalid-url' };
  }

  try {
    if (await isSsrfBlocked(parsedUrl.hostname)) {
      return { ok: false, reason: 'ssrf-blocked' };
    }
  } catch {
    // DNS lookup failure during SSRF check — treat as DNS dead
    return { ok: true, data: { status: 'dead', reason: 'dns' } };
  }

  // 3. Follow redirects manually
  let currentUrl = normalizedUrl;
  let hops = 0;
  let lastStatus = 0;
  let finalUrl = normalizedUrl;

  while (hops <= MAX_REDIRECT_HOPS) {
    let res: Response;
    try {
      res = await probe(currentUrl, PROBE_TIMEOUT_MS);
    } catch (err: unknown) {
      // Check for abort (timeout)
      if (isAbortError(err)) {
        return { ok: true, data: { status: 'dead', reason: 'timeout' } };
      }
      // DNS failure (real code is on err.cause.code for Node's fetch)
      if (DNS_ERROR_CODES.has(errorCode(err) ?? '')) {
        return { ok: true, data: { status: 'dead', reason: 'dns' } };
      }
      // Any other TCP error → fetch failed (not dead by DNS)
      return { ok: false, reason: 'fetch-failed' };
    }

    lastStatus = res.status;
    // We only need status + headers; release the socket
    await res.body?.cancel().catch(() => {});

    // 3xx redirect handling
    if (lastStatus >= 300 && lastStatus < 400) {
      const location = res.headers.get('location');
      if (!location) {
        // No location header — treat as fetch-failed
        return { ok: false, reason: 'fetch-failed' };
      }

      hops++;
      if (hops > MAX_REDIRECT_HOPS) {
        return { ok: true, data: { status: 'dead', reason: 'redirect-loop' } };
      }

      // Resolve relative redirects
      let nextUrl: URL;
      try {
        nextUrl = new URL(location, currentUrl);
      } catch {
        return { ok: false, reason: 'fetch-failed' };
      }

      // SSRF check the redirect target
      try {
        if (await isSsrfBlocked(nextUrl.hostname)) {
          return { ok: false, reason: 'ssrf-blocked' };
        }
      } catch {
        return { ok: true, data: { status: 'dead', reason: 'dns' } };
      }

      // Compare domains
      const originalDomain = getDomain(parsedUrl.hostname, { allowPrivateDomains: false });
      const redirectDomain = getDomain(nextUrl.hostname, { allowPrivateDomains: false });

      const sameDomain = originalDomain === redirectDomain;

      if (!sameDomain) {
        // Cross-domain redirect → soft-dead if the destination is a homepage/search
        if (isSoftDeadPath(nextUrl.pathname, nextUrl.search)) {
          return { ok: true, data: { status: 'dead', reason: 'soft-dead' } };
        }
        // Cross-domain redirect to real content — still alive (following further)
      }

      currentUrl = nextUrl.toString();
      finalUrl = currentUrl;
      continue;
    }

    // Terminal response
    break;
  }

  if (hops > MAX_REDIRECT_HOPS) {
    return { ok: true, data: { status: 'dead', reason: 'redirect-loop' } };
  }

  // Classify terminal status
  if (lastStatus >= 200 && lastStatus < 300) {
    return { ok: true, data: { status: 'alive', finalUrl } };
  }

  if (lastStatus === 401 || lastStatus === 429) {
    return { ok: true, data: { status: 'unknown' } };
  }

  if (lastStatus === 403) {
    return { ok: true, data: { status: 'unknown' } };
  }

  if (lastStatus === 404) {
    return { ok: true, data: { status: 'dead', reason: 'http-404' } };
  }

  if (lastStatus === 410) {
    return { ok: true, data: { status: 'dead', reason: 'http-410' } };
  }

  if (lastStatus >= 500 && lastStatus < 600) {
    return { ok: true, data: { status: 'dead', reason: `http-${lastStatus}` } };
  }

  // Fallback for unexpected status codes
  return { ok: true, data: { status: 'unknown' } };
}
