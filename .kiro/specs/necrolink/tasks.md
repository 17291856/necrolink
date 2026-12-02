# Implementation Plan: Necrolink

## Overview

Implement Necrolink as a Next.js (App Router) + TypeScript application deployed on Vercel. The plan follows a strict backend-first order: scaffold → pure lib modules (URL normalization, Wayback client, extraction/sanitization) → API route handlers → UI → permalink route → README. All network-touching functions return a typed `ApiResult<T>` discriminated union and never throw. Property-based tests for URL normalization, `pickSnapshot`, and HTML sanitization are **required** tasks; network mock tests are optional.

---

## Tasks

- [x] 1. Scaffold the project
  - The repo root is NOT empty (`.kiro/`, `docs/`, `LICENSE`, `.gitignore`, `KIRO-KICKOFF.md`, `作戰計畫.md`), so `create-next-app` will refuse to run here. Scaffold into a temporary sibling folder non-interactively, e.g. `npx create-next-app@latest ../necrolink-tmp --ts --tailwind --app --eslint --no-src-dir --import-alias "@/*" --use-npm --yes`, then move its files into the repo root and delete the temp folder. Never overwrite or delete the existing `.kiro/`, `docs/`, `LICENSE`.
  - Merge `.gitignore`: keep the existing lines (including the note that `.kiro/` must never be ignored) and add Next.js entries.
  - Install runtime dependencies: `@mozilla/readability`, `linkedom`, `sanitize-html`, `@types/sanitize-html`, `tldts`, `turndown`, `@types/turndown`
  - Install dev/test dependencies: `vitest`, `@vitejs/plugin-react`, `fast-check`
  - Create `vitest.config.ts` with `environment: 'node'`, `globals: true`, and `coverage: { reporter: ['text', 'lcov'] }`
  - Confirm `tsconfig.json` has `"strict": true`
  - Create the `tests/` directory with a placeholder smoke test (`it('true is true', () => expect(true).toBe(true))`)
  - Create the `lib/`, `components/`, and `app/api/` directory stubs matching the structure in steering/structure.md
  - Verify `npm test -- --run` exits 0
  - _Requirements: 9.3_

- [x] 2. Implement `lib/url.ts` and SSRF guard
  - Define and export all shared TypeScript interfaces used throughout the project (`ApiResult<T>`, `VitalsStatus`, `DeadReason`, `VitalsResult`, `Snapshot`, `SeanceResult`, `ResurrectedPage`, `LinkStatus`, `AutopsyResult`, `NormalizeResult`) in `lib/types.ts`
  - Implement `normalizeUrl(input: string): NormalizeResult` in `lib/url.ts`:
    - Prepend `http://` when no scheme is present
    - Parse with the WHATWG `URL` constructor (handles IDN → punycode natively in Node.js)
    - Strip tracking parameters: `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `fbclid`, `gclid`
    - Normalize root-only trailing slash (`http://example.com/` → `http://example.com`)
    - Return `{ ok: false, reason: 'invalid-url' }` for unparseable inputs
    - Return `{ ok: false, reason: 'invalid-scheme' }` for non-http/https schemes
  - Implement `isSsrfBlocked(hostname: string): Promise<boolean>` using `dns.promises.lookup`; block `127.0.0.0/8`, `::1`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `fe80::/10`, `169.254.169.254`
  - [x] 2.1 Write PBT: idempotence — `normalize(normalize(u)).url === normalize(u).url` for `fc.webUrl()` inputs (100 runs)
    - **Property 1: URL normalization is idempotent**
    - **Validates: Requirements 1.7, 12.1**
  - [x] 2.2 Write PBT: normalized output is a valid URL — `new URL(result.url)` does not throw (100 runs)
    - **Property 2: Normalized URLs are themselves valid URLs**
    - **Validates: Requirements 1.1, 1.3, 1.4, 1.6, 12.2**
  - [x] 2.3 Write PBT: tracking parameters are stripped — inject any subset of tracking keys into `fc.webUrl()` and assert none appear in normalized output (100 runs)
    - **Property 3: Tracking parameters are stripped from all valid URLs**
    - **Validates: Requirements 1.2, 12.1**
  - [ ]* 2.4 Write example-based fixture tests from `docs/demo-urls.md`
    - Test that `www.dmoz.org` (no scheme) normalizes to `http://www.dmoz.org`
    - Test that UTM-laden URLs strip tracking params
    - Test that IDN hostnames are preserved as punycode
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 12.4_

- [x] 3. Implement `lib/wayback.ts`
  - Define `Snapshot` type (re-export from `lib/types.ts`)
  - Implement `fetchCdx(url: string): Promise<ApiResult<Snapshot[]>>`:
    - CDX endpoint: `https://web.archive.org/cdx/search/cdx?url=<url>&output=json&filter=statuscode:200&collapse=timestamp:8&limit=-300&fl=timestamp,length,original`
    - 20-second timeout; `User-Agent: Necrolink/1.0 (+https://github.com/necrolink)`
    - Parse CDX JSON rows (skip header row); map to `Snapshot[]`
    - Sort descending by timestamp before caching
    - On 503/504: retry exactly once after a 1-second delay; on second failure return `{ ok: false, reason: 'cdx-unavailable' }`
    - On success: store in module-level `Map<string, Snapshot[]>` keyed by `cdx:<normalizedUrl>`
  - Implement `getCachedCdx(url: string): Snapshot[] | null` — returns cached list or null
  - Implement `fetchSnapshot(timestamp: string, url: string): Promise<ApiResult<string>>`:
    - URL format: `https://web.archive.org/web/<timestamp>id_/<url>`
    - 20-second timeout; same User-Agent header
    - On non-2xx or timeout: return `{ ok: false, reason: 'fetch-failed' }`
  - [x]* 3.1 Write unit tests for retry logic (mocked fetch; assert CDX called twice on 503)
    - _Requirements: 3.4, 9.6_
  - [x]* 3.2 Write unit tests for cache hit/miss (assert second call to `fetchCdx` for same URL does not call fetch again)
    - _Requirements: 9.5_

- [x] 4. Implement `lib/extract.ts` (Readability, sanitization, link rewriting, outbound link extraction)
  - Define `SANITIZE_CONFIG` for `sanitize-html`:
    - `allowedTags`: `p`, `h1`–`h6`, `a`, `ul`, `ol`, `li`, `blockquote`, `pre`, `code`, `strong`, `em`, `b`, `i`, `u`, `s`, `table`, `thead`, `tbody`, `tr`, `th`, `td`, `img`, `figure`, `figcaption`, `dl`, `dt`, `dd`, `hr`, `br`, `span`, `div`, `section`, `article`
    - `allowedAttributes`: `a: ['href','title']`, `img: ['src','alt','title','width','height']`, `td/th: ['colspan','rowspan']`
    - `allowedSchemes: ['http','https']`
    - `transformTags.a`: add `rel="noopener noreferrer nofollow"` to every `<a>`
    - `<style>`, `<link>`, `<meta>`, `<base>` are outside `allowedTags`; `style` attributes are outside `allowedAttributes` — both are stripped automatically
  - Implement `sanitizeContent(html: string): string` — thin wrapper around `sanitize-html` with `SANITIZE_CONFIG`
  - Implement `rewriteLinks(html: string, timestamp: string, originalUrl: string): string` using linkedom:
    - `<img src>` → `https://web.archive.org/web/<timestamp>im_/<src>` (both relative and absolute)
    - Same-site `<a href>` → `https://web.archive.org/web/<timestamp>/<href>`
  - Implement `extractOutboundLinks(rawHtml: string, originalUrl: string): string[]` using linkedom:
    - Parse the RAW archived HTML in a fresh linkedom document (sanitize-html would drop the `<nav>/<header>/<footer>` tags but keep their links, so filtering must happen before sanitization). Only validated http/https href strings leave the server, never markup.
    - Remove `<nav>`, `<header>`, `<footer>`, `<script>` subtrees
    - Collect all `<a href>` with `http`/`https` scheme
    - Deduplicate by normalized URL
    - Filter to outbound: eTLD+1 of href ≠ eTLD+1 of originalUrl (via `tldts`)
    - Cap at 60
  - Implement `extractContent(html: string, timestamp: string, originalUrl: string): { content: string; title: string; charCount: number; outboundLinks: string[] }`:
    - Readability MUTATES the document it parses, so use separate fresh linkedom parses: one for Readability, one for the raw-body fallback, one for `extractOutboundLinks`
    - Parse with linkedom → `new Readability(doc).parse()`
    - If `article.textContent.length >= 200` use `article.content`; else use the body innerHTML of a fresh parse
    - Apply `sanitizeContent`, then `rewriteLinks`
    - Run `extractOutboundLinks` on the raw HTML (see above)
  - Export `pickSnapshot(snapshots: Snapshot[], getCharCount: (s: Snapshot) => number): Snapshot | null`:
    - Iterate snapshots (assumed sorted descending); check the first 3 only
    - Return the first with `getCharCount(s) >= 200`; return `null` if none qualify
  - [x] 4.1 Write PBT: sanitization strips all dangerous content — no `<script>`, `<iframe>`, `on*`, `javascript:`, `<form>`, `<style>` in output (100 runs)
    - **Property 5: Sanitized HTML contains no dangerous elements or attributes**
    - **Validates: Requirements 7.1, 7.2, 7.4, 12.1**
  - [x] 4.2 Write PBT: all `<a>` elements carry `rel="noopener noreferrer nofollow"` after sanitization (100 runs)
    - **Property 6: All `<a>` elements in sanitized output carry noopener/noreferrer/nofollow**
    - **Validates: Requirements 7.3**
  - [x] 4.3 Write PBT: all `<img src>` values start with `https://web.archive.org/web/...im_/` after `rewriteLinks` (100 runs using `fc.webUrl()` for image src values and a 14-char timestamp string)
    - **Property 7: Image sources in resurrected content resolve through Wayback image proxy**
    - **Validates: Requirements 4.4**
  - [x] 4.4 Write PBT: `pickSnapshot` returns newest candidate with charCount ≥ 200; returns `null` if none of first 3 qualify (200 runs using injected `getCharCount` and `fc.date`-derived 14-digit timestamps)
    - **Property 4: `pickSnapshot` returns the newest candidate with sufficient content**
    - **Validates: Requirements 3.2, 3.3, 3.10, 12.3**

- [x] 5. Implement vitals classifier and `POST /api/vitals`
  - Implement `classifyVitals(url: string): Promise<ApiResult<VitalsResult>>` (can live in `lib/vitals.ts`):
    - Call `normalizeUrl`; return early on `{ ok: false }` with the reason
    - Resolve hostname via `dns.promises.lookup`; return `{ ok: false, reason: 'ssrf-blocked' }` if blocked
    - Issue HEAD request with 8-second timeout, `redirect: 'manual'`, descriptive User-Agent
    - On 405/403/501 or TCP-level error from HEAD: retry with GET
    - Manually follow redirects: on each hop, DNS-check the new hostname, increment hop counter; `> 5 hops` → `dead(redirect-loop)`
    - On DNS failure (ENOTFOUND / ESERVFAIL) → `dead(dns)`
    - On 404 / 410 → `dead(http-404)` / `dead(http-410)`
    - On 5xx → `dead(http-<status>)`
    - On 8-second timeout → `dead(timeout)`
    - On redirect to a different eTLD+1 at path `/` or a known search pattern → `dead(soft-dead)` (use `tldts`)
    - On redirect within the same eTLD+1 (http→https, bare→www) → `alive`
    - On 401/403/429 → `unknown`
    - On 200 → `alive`
  - Create `app/api/vitals/route.ts`:
    - `export const maxDuration = 60`
    - Parse `{ url }` from JSON body; call `classifyVitals`; return `ApiResult<VitalsResult>` JSON
  - [x] 5.1 Write example-based mock tests for each row in `docs/demo-urls.md` (REQUIRED: the soft-death / unknown rules are the core logic)
    - Mock `fetch` and `dns.promises.lookup` via `vi.mock`/`vi.spyOn`
    - Cover: DNS dead, HTTP 404, soft-dead redirect, same-domain redirect (alive), 403 (unknown)
    - _Requirements: 2.1–2.11, 8.2, 8.3, 12.5, 12.6_

- [x] 6. Implement `GET /api/seance`
  - Create `app/api/seance/route.ts`:
    - `export const maxDuration = 60`
    - Read `url` from `searchParams`; call `normalizeUrl`; return early on error
    - Call `fetchCdx(normalizedUrl)` from `lib/wayback.ts`
    - If result is `{ ok: false }`: return the error reason
    - If snapshot list is empty: return `{ ok: false, reason: 'no-snapshots' }`
    - Set `selected = snapshots[0]` (most recent, already sorted descending by `fetchCdx`)
    - Return `{ ok: true, data: { snapshots, selected } }`
  - [x]* 6.1 Write unit tests with mocked CDX responses
    - Test empty snapshot list returns `no-snapshots`
    - Test CDX unavailable after retry returns `cdx-unavailable`
    - Test normal list returns snapshots sorted descending with `selected === snapshots[0]`
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 12.8_

- [x] 7. Implement `GET /api/resurrect` with `pickSnapshot` fallback
  - Create `app/api/resurrect/route.ts`:
    - `export const maxDuration = 60`
    - Read `url` and `ts` from `searchParams`; call `normalizeUrl`; return early on error
    - If CDX cache is cold (permalink load path), call `fetchCdx(normalizedUrl)` to warm it
    - Start 50-second time budget; track elapsed per fetch attempt
    - Attempt 1: call `fetchSnapshot(ts, normalizedUrl)` with `min(20s, remainingBudget)` timeout
    - After each fetch: call `extractContent`; if `charCount >= 200` → done
    - If `charCount < 200` and attempts < 3 and budget > 0: read CDX cache via `getCachedCdx`, find the next 1–2 earlier timestamps, attempt additional fetches
    - After 3 attempts or budget exhausted: if still `charCount < 200` use the sanitized raw body from the last successful fetch
    - Build `ResurrectedPage`:
      - `title`: from Readability or `'Untitled'`
      - `content`: sanitized HTML string
      - `snapshotDate`: parse 14-digit timestamp to ISO-8601 date string
      - `originalUrl`: the normalized URL
      - `archiveUrl`: `https://web.archive.org/web/<timestamp>/<normalizedUrl>`
      - `timestamp`: the 14-digit timestamp actually used
      - `extractedCharCount`: character count of extracted text content
      - `outboundLinks`: from `extractContent`
    - Return `{ ok: true, data: ResurrectedPage }`; on all failures return `{ ok: false, reason: 'fetch-failed' | 'extract-failed' }`
  - [x]* 7.1 Write unit test for fallback path
    - First snapshot returns < 200 chars; second returns ≥ 200 chars; assert `result.data.timestamp` equals second snapshot's timestamp
    - Mock `fetchSnapshot` and `getCachedCdx`
    - _Requirements: 3.2, 4.7, 4.8, 4.9, 12.3_

- [x] 8. Implement `POST /api/autopsy`
  - Create `app/api/autopsy/route.ts`:
    - `export const maxDuration = 60`
    - Parse `{ urls, originalUrl, timestamp }` from JSON body; validate `urls.length <= 10`
    - For each URL: reuse `classifyVitals` from `lib/vitals.ts` (do NOT duplicate the probe logic), so soft-death, SSRF and redirect rules are identical
    - Enforce max 6 concurrent probes (use a small in-house semaphore; no extra dependency needed)
    - Classification per URL:
      - vitals `alive` → `alive`
      - vitals `unknown` → `unknown`
      - vitals `dead` (any reason, including soft-dead) → call a new lightweight `findLatestSnapshot(url)` in `lib/wayback.ts` that uses `https://archive.org/wayback/available?url=<url>` with an 8 s timeout and the shared cache (do NOT use the 300-row `fetchCdx` per link; it is too slow for a 10-link batch)
        - snapshot found → `dead-with-archive` (include `archiveUrl = https://web.archive.org/web/<snapshot.timestamp>/<url>`)
        - no snapshot → `dead`
    - Any individual probe exception → `{ url, status: 'unknown' }` (do not fail the batch)
    - Return `{ ok: true, data: AutopsyResult[] }`
  - [x]* 8.1 Write unit tests covering all four `LinkStatus` paths (mocked fetch + mocked CDX)
    - `alive`: mock returns 200
    - `unknown`: mock returns 403
    - `dead`: mock returns ENOTFOUND + empty CDX response
    - `dead-with-archive`: mock returns 404 + CDX response with one snapshot
    - _Requirements: 5.5–5.13, 8.4, 12.7_

- [x] 9. Build UI components and Summon screen
  - `components/Candle.tsx`:
    - Props: `stage: 'vitals' | 'seance' | 'resurrect' | 'autopsy'`, `label: string`
    - Rotating ritual-circle SVG using Tailwind `animate-spin`
    - When `prefers-reduced-motion: reduce` (CSS media query class): replace spin with static opacity pulse
    - _Requirements: 11.1, 11.2_
  - `components/Tombstone.tsx`:
    - Props: `result: AutopsyResult`
    - Skull icon + truncated original URL
    - When `status === 'dead-with-archive'`: "View archived version" button linking to `archiveUrl`
    - When `status === 'alive'`: heartbeat pulse dot indicator
    - _Requirements: 5.12, 11.4_
  - `components/Timeline.tsx`:
    - Props: `snapshots: Snapshot[]`, `selected: Snapshot`, `onSelect: (s: Snapshot) => void`
    - Group snapshots by year; render each year as a labeled horizontal row of clickable dots
    - `overflow-x-auto` for horizontal scroll on mobile
    - _Requirements: 3.3, 11.3_
  - `components/ResurrectedArticle.tsx`:
    - Props: `page: ResurrectedPage`
    - "Last seen alive" header bar: original URL + formatted snapshot date + direct Wayback link
    - `max-w-prose` centered content; render `page.content` via `dangerouslySetInnerHTML`
    - Export buttons: "Download Markdown" (turndown + YAML header) and "Copy Citation URL" (clipboard API + "Copied!" flash)
    - _Requirements: 4.6, 6.1, 6.2, 11.5_
  - `app/page.tsx` (Summon screen):
    - Large URL `<input>` + Submit button (dark ritual theme: `bg-zinc-950`, `text-zinc-100`, `accent-green-400`)
    - Three example chips pre-filling the input: DMOZ Taiwan (`http://www.dmoz.org/Regional/Asia/Taiwan/`), wretch.cc blog (`http://www.wretch.cc/blog/`), blog.yam.com (`http://blog.yam.com/`)
    - On submit: `POST /api/vitals` → show `<Candle stage="vitals" />`; on result:
      - `alive`/`unknown`: show informational message + "Look up archives anyway" button
      - `dead`/`soft-dead`: auto-proceed to `GET /api/seance` → show `<Candle stage="seance" />` → `<Timeline>`
    - On snapshot select (auto or user-driven): `GET /api/resurrect` → show `<Candle stage="resurrect" />` → `<ResurrectedArticle>`
    - After resurrect: batch `page.outboundLinks` in groups of 10, POST each batch to `/api/autopsy` → show `<Candle stage="autopsy" />` → render `<Tombstone>` / heartbeat components progressively
    - Responsive layout: single-column, min-width 320px, no horizontal overflow, `prefers-reduced-motion` respected throughout
    - Visible focus indicators on all interactive elements; color-contrast ≥ 4.5:1
    - _Requirements: 1.5, 2.11, 3.5, 3.6, 4.6–4.8, 5.4, 6.3, 10.1–10.4, 11.1–11.7_

- [x] 10. Implement permalink route and Export feature
  - `app/r/[...url]/page.tsx`:
    - `await params` (Next.js 15+ — `params` is a Promise)
    - Reconstruct original URL: join slug segments with `/`, then replace first `http:/` that is not `http://` with `http://`
    - Auto-trigger the full vitals → seance → resurrect pipeline on page load without user interaction
    - Render the same Candle/Timeline/ResurrectedArticle/AutopsySection layout as the Summon screen but without the URL input form
    - _Requirements: 6.3, 6.4_
  - Export buttons (wired inside `ResurrectedArticle`):
    - "Download Markdown": use `turndown` to convert `page.content` HTML to Markdown; prepend YAML-like header with `title`, `originalUrl`, `lastSeenAlive` (snapshot date), `archiveUrl`; trigger `<a download>` browser download
    - "Copy Citation URL": copy `page.archiveUrl` to clipboard; show a brief "Copied!" confirmation label for 2 seconds
    - _Requirements: 6.1, 6.2, 6.5_

- [ ] 11. Write README
  - Project name ("Necrolink — the dead-link necromancer"), one-liner, screenshot/GIF placeholder
  - Live Vercel demo URL (placeholder until deployed)
  - "How it works" section: Summon → Séance → Resurrection → Autopsy → Export (5-step flow)
  - Kiro usage section: Steering files, Spec workflow, Hooks, Property-based tests, MCP
  - Tech stack table: Next.js, TypeScript, Tailwind CSS, Vitest, fast-check, `@mozilla/readability`, linkedom, `sanitize-html`, `tldts`, `turndown`
  - Local development instructions: `npm install`, `npm run dev`, `npm test -- --run`
  - Internet Archive attribution and fair-use note
  - MIT license badge
  - _Requirements: none (non-code artifact — README only)_

- [ ] 12. Production readiness check
  - Run `npm run build` and fix every type and lint error until it succeeds
  - Run `npm test -- --run` and make sure all required tests pass
  - Run the app with `npm run start` and manually check the DMOZ Taiwan example end to end (vitals → séance → resurrection → autopsy)
  - _Requirements: 9.3_

---

## Notes

- Sub-tasks **without** `*` are required and must be implemented.
- Sub-tasks **marked with `*`** are optional and may be skipped for a faster MVP, but should be completed when time allows.
- Property-based tests in tasks 2 and 4 are **required** (no `*`) because they validate universal correctness properties of the normalization and sanitization pipelines.
- All `lib/` modules must remain free of React and Next.js imports so they can be tested with a plain Node.js Vitest environment.
- Each route handler must export `export const maxDuration = 60` and return `ApiResult<T>` JSON.
- Run tests with `vitest --run` (single execution, no watch mode).
- Tasks 1–8 (backend scaffold, lib modules, and API routes) must all complete before any UI code is written (tasks 9–11).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "2.2", "2.3"] },
    { "id": 2, "tasks": ["2.4"] },
    { "id": 3, "tasks": ["3.1", "3.2"] },
    { "id": 4, "tasks": ["4.1", "4.2", "4.3", "4.4"] },
    { "id": 5, "tasks": ["5.1"] },
    { "id": 6, "tasks": ["6.1"] },
    { "id": 7, "tasks": ["7.1"] },
    { "id": 8, "tasks": ["8.1"] },
    { "id": 9, "tasks": ["9"] },
    { "id": 10, "tasks": ["10"] },
    { "id": 11, "tasks": ["11"] },
    { "id": 12, "tasks": ["12"] }
  ]
}
```
