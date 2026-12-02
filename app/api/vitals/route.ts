import { classifyVitals } from '../../../lib/vitals.js';

export const maxDuration = 60;

export async function POST(request: Request) {
  let url: string | undefined;

  try {
    const body = await request.json();
    url = body?.url;
  } catch {
    return Response.json({ ok: false, reason: 'invalid-request' }, { status: 400 });
  }

  if (!url || typeof url !== 'string') {
    return Response.json({ ok: false, reason: 'missing-url' }, { status: 400 });
  }

  const result = await classifyVitals(url);
  return Response.json(result);
}
