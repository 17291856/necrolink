import { normalizeUrl } from './url';
import { fetchCdx, fetchSnapshot, getCachedCdx } from './wayback';
import { extractContent } from './extract';
import type { ApiResult, ResurrectedPage } from './types';

const DEFAULT_BUDGET_MS = 50_000;
const DEFAULT_PER_ATTEMPT_TIMEOUT_MS = 20_000;
const MIN_CONTENT_CHARS = 200;
const MAX_ATTEMPTS = 3;

/**
 * Validates that a snapshot timestamp is a 14-digit YYYYMMDDHHmmss string.
 */
export function isValidTimestamp(ts: string): boolean {
  return /^\d{14}$/.test(ts);
}

/**
 * Converts a 14-digit Wayback timestamp (YYYYMMDDHHmmss) to an ISO-8601 UTC string.
 */
export function parseTimestampToIso(ts: string): string {
  const year = ts.slice(0, 4);
  const month = ts.slice(4, 6);
  const day = ts.slice(6, 8);
  const hour = ts.slice(8, 10);
  const minute = ts.slice(10, 12);
  const second = ts.slice(12, 14);
  return `${year}-${month}-${day}T${hour}:${minute}:${second}.000Z`;
}

export interface ResurrectOptions {
  budgetMs?: number;
  perAttemptTimeoutMs?: number;
}

/**
 * Fetches an archived snapshot, extracts and sanitizes its content, and falls
 * back to up to 2 earlier cached snapshots if extracted content is < 200 chars.
 */
export async function resurrectWithFallback(
  rawUrl: string,
  ts: string,
  options: ResurrectOptions = {},
): Promise<ApiResult<ResurrectedPage>> {
  const normalized = normalizeUrl(rawUrl);
  if (!normalized.ok) {
    return { ok: false, reason: normalized.reason };
  }
  const normalizedUrl = normalized.url;

  if (!isValidTimestamp(ts)) {
    return { ok: false, reason: 'invalid-timestamp' };
  }

  const budgetMs = options.budgetMs ?? DEFAULT_BUDGET_MS;
  const perAttemptTimeoutMs = options.perAttemptTimeoutMs ?? DEFAULT_PER_ATTEMPT_TIMEOUT_MS;
  const startTime = Date.now();

  // Warm the CDX cache if cold (e.g. permalink entry path)
  let cached = getCachedCdx(normalizedUrl);
  if (cached === null) {
    const cdx = await fetchCdx(normalizedUrl);
    cached = cdx.ok ? cdx.data : null;
  }

  // Build up to 3 candidate timestamps: requested ts + up to 2 earlier snapshots
  const candidates: string[] = [ts];
  if (cached && cached.length > 0) {
    const seen = new Set<string>(candidates);
    for (const snap of cached) {
      if (candidates.length >= MAX_ATTEMPTS) break;
      if (snap.timestamp < ts && !seen.has(snap.timestamp)) {
        seen.add(snap.timestamp);
        candidates.push(snap.timestamp);
      }
    }
  }

  let anyFetchSucceeded = false;
  let bestAttempt: { ts: string; extracted: ReturnType<typeof extractContent> } | null = null;

  for (const candidateTs of candidates) {
    const remaining = budgetMs - (Date.now() - startTime);
    if (remaining <= 0) break;

    const attemptTimeout = Math.min(perAttemptTimeoutMs, remaining);
    const snap = await fetchSnapshot(candidateTs, normalizedUrl, attemptTimeout);
    if (!snap.ok) continue;

    anyFetchSucceeded = true;

    let extracted: ReturnType<typeof extractContent>;
    try {
      extracted = extractContent(snap.data, candidateTs, normalizedUrl);
    } catch {
      continue;
    }

    if (bestAttempt === null || extracted.charCount > bestAttempt.extracted.charCount) {
      bestAttempt = { ts: candidateTs, extracted };
    }

    if (extracted.charCount >= MIN_CONTENT_CHARS) {
      break;
    }
  }

  if (!anyFetchSucceeded) {
    return { ok: false, reason: 'fetch-failed' };
  }

  if (!bestAttempt || bestAttempt.extracted.content.trim().length === 0) {
    return { ok: false, reason: 'extract-failed' };
  }

  return {
    ok: true,
    data: {
      title: bestAttempt.extracted.title || 'Untitled',
      content: bestAttempt.extracted.content,
      snapshotDate: parseTimestampToIso(bestAttempt.ts),
      originalUrl: normalizedUrl,
      archiveUrl: `https://web.archive.org/web/${bestAttempt.ts}/${normalizedUrl}`,
      timestamp: bestAttempt.ts,
      extractedCharCount: bestAttempt.extracted.charCount,
      outboundLinks: bestAttempt.extracted.outboundLinks,
    },
  };
}
