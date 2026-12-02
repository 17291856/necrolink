/**
 * Reconstructs the original target URL from Next.js catch-all `/r/[...url]`
 * slug segments and optional query parameters.
 */
export function reconstructPermalinkUrl(
  segments: string[],
  searchParams?: Record<string, string | string[] | undefined>,
): string {
  const decoded = segments.map((seg) => {
    try {
      return decodeURIComponent(seg);
    } catch {
      return seg;
    }
  });

  let joined = decoded.join('/').replace(/^(https?):\/(?!\/)/i, '$1://');

  if (searchParams && !joined.includes('?')) {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(searchParams)) {
      if (Array.isArray(value)) {
        for (const v of value) qs.append(key, v);
      } else if (typeof value === 'string') {
        qs.set(key, value);
      }
    }
    const query = qs.toString();
    if (query) {
      joined = `${joined}?${query}`;
    }
  }

  return joined;
}
