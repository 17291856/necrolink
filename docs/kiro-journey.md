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
