import { normalizeUrl } from '../../../lib/url';
import { isValidTimestamp, resurrectWithFallback } from '../../../lib/resurrect';

export const maxDuration = 60;

/**
 * GET /api/resurrect?url=<url>&ts=<14-digit timestamp>
 * Fetches the archived snapshot, extracts and sanitizes content, and falls back
 * to up to 2 earlier cached snapshots if extracted text is < 200 chars.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawUrl = searchParams.get('url');
  const ts = searchParams.get('ts');

  if (!rawUrl) {
    return Response.json({ ok: false, reason: 'missing-url' }, { status: 400 });
  }

  if (!ts) {
    return Response.json({ ok: false, reason: 'missing-timestamp' }, { status: 400 });
  }

  const normalized = normalizeUrl(rawUrl);
  if (!normalized.ok) {
    return Response.json({ ok: false, reason: normalized.reason }, { status: 400 });
  }

  if (!isValidTimestamp(ts)) {
    return Response.json({ ok: false, reason: 'invalid-timestamp' }, { status: 400 });
  }

  const result = await resurrectWithFallback(normalized.url, ts);
  return Response.json(result);
}
