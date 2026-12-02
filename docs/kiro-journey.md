# How Necrolink was built with Kiro (working log)

Raw notes for the Devpost "How we used Kiro" write-up. Newest at the bottom.

## 1. Steering first (Dec 1)
- Wrote three steering docs before any code: `product.md` (problem, audience, the "séance" flow, design direction), `tech.md` (stack, archive.org politeness rules, sanitization, typed results, testing priorities), `structure.md` (folder layout, "never ignore `.kiro/`").
- Probed real dead sites before writing the spec and recorded them in `docs/demo-urls.md`. That probing found two rules a naive classifier gets wrong:
  - **Soft death**: wretch.cc, GeoCities and Kimo don't 404, they 301 to a Yahoo homepage. Status-code-only logic would call them alive.
  - **403 ≠ dead**: bot-blocking sites must be "unknown".
- Those rules went into the kickoff prompt (`KIRO-KICKOFF.md`) so the spec started from real data.

## 2. Spec: requirements (2 rounds)
- Round 1: Kiro produced 10 requirements in EARS format, covering all five MVP features.
- Review found gaps, sent back as one 12-point revision. The key ones:
  - Readability drops link-dense content, so the hero demo (DMOZ Taiwan directory) would have **zero links to autopsy** → autopsy must read the full document.
  - 60 links × 8 s timeouts would blow the serverless time limit → client-driven batches of 10 with progressive tombstones.
  - archive.org CDX queries took 10–30 s in testing → split timeouts (20 s archive / 8 s live probes).
  - Missing SSRF protection (private IPs, metadata endpoint, redirect hop cap).
  - Strict CSP would break Next.js hydration → dropped in favor of server-side allowlist sanitization.
  - Public Suffix List (`tldts`) so `.com.tw` domains compare correctly.
  - No UI requirement existed even though Design is 20% of judging → added the themed UI + one-click example chips.
- Round 2: Kiro applied all 12 and added a `redirect-loop` dead reason on its own.

## 3. Spec: design (2 rounds)
- Round 1: architecture, sequence diagrams, typed contracts, 8 correctness properties.
- Review found three integration gaps and three broken tests:
  - `ResurrectedPage` had no `outboundLinks` → client couldn't drive the autopsy.
  - The "try earlier snapshot" fallback had no owner → moved into `/api/resurrect` with a 50 s time budget under `maxDuration = 60`.
  - DOMPurify + linkedom on the server is fragile → `sanitize-html`.
  - Property 4 was tautological (generated length ≥ 500, asserted ≥ 500) → rewritten as a pure `pickSnapshot(snapshots, getCharCount)` property.
  - Property 8 was async inside a sync `fc.property` → silently never checked → `fc.asyncProperty`.
  - Pinned Next 14 → unpinned; Next 15+ async `params`.
- Round 2: Kiro applied all 8.

## 4. Spec: tasks
- Asked for ≤14 tasks, backend before UI, PBTs required. Kiro produced 11.
- Hand-edited `tasks.md` (no credits spent) to fix: non-empty folder breaks `create-next-app`; nav links leak past `sanitize-html`, so link extraction must run on raw HTML; Readability mutates its DOM (needs separate parses); autopsy should reuse the vitals classifier and the light availability API; vitals fixture tests made required; added task 12 (build + end-to-end check).

## 5. Task 1: scaffold
- Kiro ran `create-next-app` correctly (Next.js 16.4, React 19, Tailwind 4), but its terminal gave up waiting on a slow `npm install` and started retrying workarounds (`scaffold.bat`). Those were rejected. The install had actually succeeded in the background; the scaffold was moved into the repo and the remaining dependencies installed manually (`@types/node` bumped to 24 to satisfy vitest 5).
- Lesson: long-running installs are better run outside the agent loop; keep the agent on code.
- Kiro then finished the rest of task 1 (vitest config, smoke test, folders). Review caught that `globals: true` tests type-check fine under vitest but fail `tsc` (`Cannot find name 'it'`), which would have broken `next build` on deploy day → added `vitest-globals.d.ts`.

## 6. Task 2: URL normalizer + SSRF guard
- Kiro dispatched a `spec-task-execution` sub-agent: wrote `lib/types.ts`, `lib/url.ts`, and three fast-check properties (idempotence, valid output, tracking params stripped). All green, 2.74 credits.
- Kiro's terminal hit two Windows snags on its own (`&&` not valid in Windows PowerShell 5.1, then `npm.ps1` blocked by execution policy) and recovered by switching to `cmd /c`.
- Review probed the code with hostile inputs. All three PBTs passed, but they only generate `http(s)` URLs (`fc.webUrl()`), so they never reached the scheme branch:
  - `ftp://example.com/x` → accepted as `http://ftp//example.com/x` (scheme check was `startsWith('http://')`, so any other scheme got `http://` glued on front). Same for `file:///etc/passwd` and even `HTTP://Example.com`.
  - SSRF guard missed `0.0.0.0` (reaches localhost on Linux), IPv4-mapped IPv6 (`::ffff:127.0.0.1`), and IPv6 unique-local `fc00::/7`, which includes AWS's IPv6 metadata address `fd00:ec2::254`.
- Fix direction: detect a scheme with `^[a-z][a-z\d+.-]*://` (case-insensitive) before deciding to prepend, and replace hand-written CIDR math with Node's `net.BlockList`, which also matches IPv4-mapped IPv6 against IPv4 rules. Plus a "non-http schemes are rejected" property and SSRF example tests so this stays fixed.
- Lesson: a property is only as strong as its generator. `fc.webUrl()` can't find bugs in inputs it never produces.
- Sent the findings back as one chat prompt. Kiro fixed both in 2 minutes (2.46 credits): `HAS_SCHEME` + dangerous-scheme regexes, `net.BlockList` with 0.0.0.0/8, 100.64/10, `::`, fc00::/7, bracket stripping. It added Property 1b (non-http schemes always rejected) and 16 example tests. 4 → 21 tests.
- Re-ran the hostile-input probe: every case now correct, including the hex mapped form `::ffff:7f00:1` that the new tests don't cover.

## 7. Task 3: Wayback client
- Kiro wrote `lib/wayback.ts` in one pass: CDX query with the exact params from the spec, User-Agent, retry once on 503/504, module-level cache, `id_` raw snapshot fetch. Optional tests 3.1/3.2 skipped.
- Review found two issues:
  - **Timeout stops too early**: the CDX timer is cleared as soon as headers arrive, so a stalled body (`res.json()`) has no timeout and could hang until Vercel kills the function.
  - **Big5 mojibake**: `res.text()` always decodes UTF-8. Checked real snapshots: the 2017 demo pages are UTF-8, but `tw.yahoo.com` in 2003 is `charset=big5`, and the "try an earlier snapshot" fallback walks *toward* older, more-likely-Big5 pages. For a tool about the old Taiwanese web, that's the core audience.
- Lesson: domain knowledge (Taiwan's Big5 era) catches bugs that generic tests don't.
- Kiro's fix (one chat prompt): `AbortSignal.timeout()` covers the whole request including the body; new pure `decodeHtml(bytes, contentType)` picks header charset → `<meta>` charset → UTF-8 and decodes with `TextDecoder`. Added `tests/wayback.test.ts`: retry (503→200, 503×2, 404 no retry, fake timers), cache, parsing, Big5 decoding, User-Agent. All fetches mocked. 21 → 35 tests.
- Live check through the real code: `tw.yahoo.com` 2003 now decodes to title "Yahoo!奇摩", 825 CJK characters, 0 replacement characters.
- The live check also caught a **spec bug** that mocked tests never could: CDX `limit=300` returns the *oldest* 300 captures. For blog.yam.com that meant "newest snapshot = 2007" when the real last capture is 2017. CDX needs `limit=-300` for the latest 300. One-character fix, applied by hand to the code, `tasks.md` and `design.md`.
- Lesson: mocks prove the code does what the spec says; only a real request proves the spec is right.

## 8. Task 4: extraction + sanitization
- Kiro wrote `lib/extract.ts` and 4 PBTs (no dangerous elements, `rel` on every link, every image routed through Wayback `im_`, `pickSnapshot` picks newest qualifying) in 3.5 min, 4.91 credits. 51 tests green.
- Review ran the full pipeline on hostile HTML: `<script>`, `onerror`, `javascript:` links, `<iframe>`, `<form>`, `<style>`, inline SVG script, and an attribute-escape trick (`alt="&quot;&gt;&lt;img onerror…"`) all neutralized. ✅
- Ran it on real snapshots (DMOZ Taiwan 2017, Yahoo!奇摩 2003 in Big5, blog.yam.com 2017). Found:
  - `tsc` fails: `article.content` can be `null` → would break `next build` on deploy. Tests alone (vitest strips types) didn't catch it.
  - `charCount` counts raw whitespace (DMOZ: 14,415 "chars" for ~1,000 visible), and the fallback branch counts HTML *markup* length. The "≥ 200 chars of real content" rule that drives snapshot fallback was effectively always true.
  - Empty title when Readability can't find one (blog.yam.com) even though the page has `<title>`.
  - Protocol-relative links (`//other.site/x`) were treated as same-site.
- **Demo data surprise**: the hero page (DMOZ Regional/Asia/Taiwan) has *no* site listings at all. It is a category hub; its 11 "outbound links" are DMOZ's search-elsewhere box. The extractor was right; our fixture notes were wrong. Recorded better candidates in `docs/demo-urls.md`; final hero pick deferred until autopsy (task 8) can measure real dead rates.
- Kiro's fix pass (7m 52s, 6.18 credits) applied all four fixes, moved sanitization to the very last step, and added Property 5b (full-pipeline sanitization PBT). Mid-run, its own tests showed linkedom returns `body = null` for HTML fragments; it debugged that itself with a scratch script and fixed `visibleTextLength`. 58 tests, `tsc` clean.
- Live re-check: DMOZ charCount now 1,020 (was 14,415 / 0). But `blog.yam.com` 2017 still crashes in `rewriteLinks` (`doc.documentElement` is null for that fragment). Same root cause as the one Kiro fixed, in a second place. Sent as a follow-up.
- Kiro's follow-up (2m 30s, 2.46 credits) added `parseFragment()` to `rewriteLinks` + 4 robustness tests. 62 tests green.
- Live re-test on a saved copy of the yam snapshot (archive.org was too slow to fetch live at the time): still crashed, now inside `visibleTextLength`. Root cause found by tracing: this real page has a `<meta http-equiv="refresh">` line **before** `<!DOCTYPE>`, so linkedom makes that `<meta>` the root element and `<body>` comes back empty (or its getter throws). No synthetic fragment test would have produced that shape. Hand-fixed (two small edits, no credits): `visibleTextLength` uses `parseFragment` too, and `extractContent` drops anything before `<!DOCTYPE`/`<html`. Added a regression test built from the real page's first lines. yam: 0 → 1,209 chars, title "yam天空部落". 63 tests, `tsc` clean.
- Also observed: the 2003 Yahoo!奇摩 snapshot took 22.7 s, over the 20 s archive timeout.

## 9. Task 5: vitals classifier
- Kiro built `lib/vitals.ts` + `POST /api/vitals` (6 min, 7.3 credits): normalize → SSRF check → HEAD (GET fallback) → manual redirect following with an SSRF check on **every hop** and a 5-hop cap → soft-death detection via eTLD+1 + homepage/search path. 15 mocked tests.
- Two of its tests failed on first run; Kiro fixed the *tests*, not the code. Checked both: legitimate test bugs (the DNS mock returned a public IP for every host, so the private-IP case could never trip; the timeout mock built the error wrong).
- Live run against the 10 fixture sites + SSRF probes: 10/14 right on the first try. All soft-death cases correct (wretch.cc, GeoCities, Kimo, AltaVista → Yahoo), 403 → unknown, Plurk alive; `localhost`, `2130706433` (decimal 127.0.0.1) and the metadata IP blocked.
- **Missed the most important case**: DNS-dead sites (DMOZ, xuite) came back `fetch-failed`, not `dead(dns)`. Node's `fetch` throws `TypeError('fetch failed')` with the real code in `err.cause.code`; the code checked `err.code`. The mock threw an error with `code` on the outside, so the test could never fail. Same lesson as task 2: a mock that doesn't match the real error shape tests nothing.
- Google Reader now ends in 404 (`/reader/about/` is gone too). The classifier was right; the fixture was stale.
- `tsc` fails again, in the test file (`dns.LookupAddress` doesn't exist).
- The Kiro free-plan credits ran out right here (hackathon credits not yet delivered), so the fix was applied by hand: read `err.cause?.code ?? err.code`; no GET retry after a timeout or DNS failure (a dead site no longer costs 16 s); any 2xx is alive; unused response bodies are cancelled. Tests now throw the **real** undici error shape (`TypeError('fetch failed', { cause: { code } })`), plus "no GET retry" call-count checks and a 204 case.
- Live re-run: **14/14 correct**, every probe under 0.7 s. 82 tests, `tsc` clean. Archive latency is the real-world risk, which is why the fallback and progressive UI matter.

## 10. Task 6: GET /api/seance + Turbopack import fix (Dec 2)
- Kiro free-plan credits ran out before task 6, so tasks 6–12 are implemented by hand following `.kiro/specs/necrolink/tasks.md` and `design.md` strictly.
- Implemented `app/api/seance/route.ts` and `tests/seance.test.ts` (7 mocked unit tests covering empty/header-only CDX responses, 503 retry → `cdx-unavailable`, descending sort + `selected === snapshots[0]`, URL normalization, missing URL, and dangerous schemes).
- Live-verified against the Next.js dev server: DMOZ Taiwan returned 246 snapshots (`20170316101142` selected), blog.yam.com returned 300 (`20170514155807`), wretch.cc returned 300 (`20131210231814`), and an unarchived URL returned `no-snapshots`.
- **Turbopack import fix**: Next.js 16 Turbopack failed to resolve `.js`-suffixed relative TypeScript imports (meaning `/api/vitals` had been broken inside Next.js even though Vitest passed). Removed `.js` suffixes across `app/`, `lib/`, and `tests/`, and verified `/api/vitals` live (DMOZ → `dead/dns`). 89 tests pass, `npx tsc --noEmit` clean.

## 11. Task 7: GET /api/resurrect with snapshot fallback (Dec 2)
- Added optional `timeoutMs` parameter to `fetchSnapshot` in `lib/wayback.ts` so the route's 50 s total budget caps each attempt at `min(20 s, remainingBudget)`.
- Implemented `lib/resurrect.ts` (`isValidTimestamp`, `parseTimestampToIso`, `resurrectWithFallback`) and `app/api/resurrect/route.ts` (`maxDuration = 60`). Warms the CDX cache when cold (for `/r/<url>` permalink loads), tries up to 2 earlier cached snapshots if extracted content is under 200 visible chars, and returns the best non-empty sanitized fallback when all 3 attempts are short.
- Added 13 mocked unit/route tests in `tests/resurrect.test.ts` (including task 7.1 fallback scenario, cold-cache warming, 3-attempt cap, error states, and query validation). 102 tests pass, `npx tsc --noEmit` clean.

## 12. Task 8: POST /api/autopsy (Dec 2)
- Added `findLatestSnapshot(url)` to `lib/wayback.ts` using `https://archive.org/wayback/available?url=` with an 8 s timeout, 1 retry on 503/504, and an in-memory `avail:` cache cleared by `__clearCdxCache()`.
- Implemented `lib/autopsy.ts` (`checkLinks`) and `app/api/autopsy/route.ts` (`maxDuration = 60`, max 10 URLs per batch). Reuses `classifyVitals` for all redirect/soft-dead/SSRF rules, enforces max 6 concurrent probes with an in-house semaphore, caps each link at 25 s, and isolates per-link failures as `unknown`.
- Added 12 tests in `tests/autopsy.test.ts` covering all four `LinkStatus` outcomes (`alive`, `unknown`, `dead`, `dead-with-archive`), soft-dead archive lookup, SSRF isolation, concurrency cap (`<= 6`), route validation, and Property 8 (`fc.asyncProperty`, 50 runs). 114 tests pass, `npx tsc --noEmit` clean.

## 13. Tasks 9 & 10: UI, Permalink Route, and Export (Dec 2)
- Built `components/Candle.tsx`, `components/Timeline.tsx`, `components/Tombstone.tsx`, `components/ResurrectedArticle.tsx`, and `components/SeanceWorkspace.tsx` using a dark ritual theme (`zinc-950`, emerald/amber accents, ≥ 4.5:1 contrast, visible `:focus-visible` rings, `prefers-reduced-motion` support, and 320 px mobile-safe layout).
- Wired `app/page.tsx` (Summon screen with 3 one-click relic chips, progressive 10-link autopsy batches, and AbortController run cancellation) and `app/r/[...url]/page.tsx` (Next.js 16 async `params`/`searchParams` wrapped in `<Suspense>` for Cache Components compatibility, backed by `lib/permalink.ts` + 4 tests in `tests/permalink.test.ts`).
- Implemented Markdown export via `turndown` with YAML frontmatter (`title`, `originalUrl`, `lastSeenAlive`, `archiveUrl`), Copy Citation URL, and Copy Permalink buttons.
- Fixed an ESLint `react-hooks/set-state-in-effect` error in `SeanceWorkspace.tsx` and an unused `dns` import warning in `lib/vitals.ts`. `npm run lint`, `npx tsc --noEmit`, `npx vitest run` (118 tests), and `npm run build` all pass.

## 14. Task 11: README.md (Dec 2)
- Replaced the `create-next-app` boilerplate `README.md` with Necrolink documentation: 5-step séance overview, honest Kiro usage summary (Steering, Spec, PBTs, Tasks 1–5 in Kiro + Tasks 6–12 by hand to spec), tech stack table, local development/verification commands, Internet Archive attribution, and MIT license badge.

## 15. Task 12: Production readiness check (Dec 2)
- Verified `npx tsc --noEmit` (0 errors), `npm run lint` (0 errors, 0 warnings), `npx vitest run` (9 test files, 118/118 tests passing), and `npm run build` (`/` static, `/api/*` dynamic, `/r/[...url]` partial prerender).
- Verified the production server (`next start -p 3000`) locally: `GET /` (200), `GET /r/http%3A%2F%2Fwww.dmoz.org%2FRegional%2FAsia%2FTaiwan%2F` (200), `GET /api/seance` (400 `missing-url`), `GET /api/resurrect` (400 `missing-timestamp`), and `POST /api/autopsy` with 11 URLs (400 `too-many-urls`).
