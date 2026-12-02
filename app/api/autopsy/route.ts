import { checkLinks } from '../../../lib/autopsy';
import type { ApiResult, AutopsyResult } from '../../../lib/types';

export const maxDuration = 60;

const MAX_BATCH_SIZE = 10;

interface AutopsyRequestBody {
  urls?: unknown;
  originalUrl?: unknown;
  timestamp?: unknown;
}

/**
 * POST /api/autopsy
 * Body: { urls: string[], originalUrl?: string, timestamp?: string }
 * Checks up to 10 outbound URLs per batch with bounded concurrency (max 6).
 */
export async function POST(request: Request) {
  let body: AutopsyRequestBody;
  try {
    body = (await request.json()) as AutopsyRequestBody;
  } catch {
    return Response.json({ ok: false, reason: 'invalid-request' }, { status: 400 });
  }

  if (!body || !Array.isArray(body.urls) || body.urls.some((u) => typeof u !== 'string')) {
    return Response.json({ ok: false, reason: 'invalid-request' }, { status: 400 });
  }

  if (body.urls.length > MAX_BATCH_SIZE) {
    return Response.json({ ok: false, reason: 'too-many-urls' }, { status: 400 });
  }

  if (body.urls.length === 0) {
    return Response.json({ ok: true, data: [] } satisfies ApiResult<AutopsyResult[]>);
  }

  const originalUrl = typeof body.originalUrl === 'string' ? body.originalUrl : undefined;
  const timestamp = typeof body.timestamp === 'string' ? body.timestamp : undefined;

  const results = await checkLinks(body.urls, originalUrl, timestamp);
  return Response.json({ ok: true, data: results } satisfies ApiResult<AutopsyResult[]>);
}
