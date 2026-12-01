---
inclusion: always
---

# Tech stack and conventions

## Stack
- Next.js (App Router) + TypeScript (strict), deployed on Vercel free tier
- Tailwind CSS for styling
- Server-side route handlers for all calls to archive.org (the CDX API does not send CORS headers, so the browser cannot call it directly)
- `@mozilla/readability` + `linkedom` (or `jsdom`) for main-content extraction on the server
- Vitest for unit tests; `fast-check` for property-based tests

## External APIs (no key needed)
- Availability: `https://archive.org/wayback/available?url=<url>`
- Snapshot list: `https://web.archive.org/cdx/search/cdx?url=<url>&output=json&filter=statuscode:200&collapse=timestamp:8`
- Raw snapshot (no Wayback toolbar): `https://web.archive.org/web/<timestamp>id_/<original-url>`

## Rules
- Be a polite archive.org client: set a descriptive User-Agent, add timeouts (8 s), cache responses in memory, limit link-autopsy concurrency (max 6 in flight) and cap checks per page (max 60 links).
- Never trust archived HTML: sanitize before rendering (strip scripts, event handlers, iframes, forms). Use DOMPurify or an allowlist sanitizer.
- URL handling must be robust: normalize scheme, strip tracking params for lookup, handle URLs without a scheme, IDNs, and trailing slashes.
- All network functions return typed results (`{ ok: true, data } | { ok: false, reason }`) instead of throwing.
- Keep the AI layer optional: the app must fully work with no LLM API key. If an LLM key is present, it may add a short "what changed since then" note.

## Testing priorities
- Property-based tests for URL normalization and for snapshot selection (the chosen snapshot is always status 200 and never later than the death date).
- Unit tests for the link classifier (alive / dead / archived-replacement / unknown).
