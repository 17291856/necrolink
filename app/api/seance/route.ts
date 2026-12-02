import { normalizeUrl } from '../../../lib/url';
import { fetchCdx } from '../../../lib/wayback';
import type { ApiResult, SeanceResult } from '../../../lib/types';

export const maxDuration = 60;

/**
 * GET /api/seance?url=<dead url>
 * Lists the Wayback Machine snapshots for a URL (latest 300, newest first)
 * and pre-selects the most recent one.
 */
export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get('url');
  if (!raw) {
    return Response.json({ ok: false, reason: 'missing-url' }, { status: 400 });
  }

  const normalized = normalizeUrl(raw);
  if (!normalized.ok) {
    return Response.json({ ok: false, reason: normalized.reason }, { status: 400 });
  }

  const cdx = await fetchCdx(normalized.url);
  if (!cdx.ok) {
    return Response.json(cdx satisfies ApiResult<SeanceResult>);
  }

  const snapshots = cdx.data;
  if (snapshots.length === 0) {
    return Response.json({ ok: false, reason: 'no-snapshots' } satisfies ApiResult<SeanceResult>);
  }

  const result: ApiResult<SeanceResult> = {
    ok: true,
    data: { snapshots, selected: snapshots[0] },
  };
  return Response.json(result);
}
