# Necrolink — the dead-link necromancer

[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](./LICENSE)

Paste a dead URL. Necrolink summons its last living snapshot from the Internet Archive, resurrects it as a clean, modern, readable page, and performs an autopsy on every outbound link it contained.

> **Live Demo:** https://necrolink-alpha.vercel.app  
> **Demo Preview:** _Screenshot / GIF placeholder — add recording before Devpost submission_

---

## How It Works (The 5-Step Séance)

1. **Summon (`POST /api/vitals`)**  
   Validates and normalizes the URL (auto-prepending `http://`, stripping tracking parameters, handling IDN punycode, and enforcing DNS-level SSRF protection across up to 5 redirect hops). Distinguishes true deaths (`dns`, `http-404`, `http-410`, `http-5xx`, `timeout`, `redirect-loop`), **soft deaths** (cross-domain redirects to a homepage or search page such as `wretch.cc` → Yahoo), and bot-blocking `unknown` responses (`401`/`403`/`429`).
2. **Séance Timeline (`GET /api/seance`)**  
   Queries the Wayback CDX API for the latest 300 daily HTTP 200 snapshots (with automatic retry on `503`/`504` and in-memory caching) and renders them grouped by year on an interactive timeline.
3. **Resurrection (`GET /api/resurrect`)**  
   Fetches the raw archived snapshot (`id_` mode, charset-aware including Big5 legacy pages), extracts the main content with `@mozilla/readability` (falling back to up to 2 earlier cached snapshots if extracted text is under 200 visible characters), rewrites relative links/images to Wayback proxy URLs, and sanitizes all HTML server-side via `sanitize-html`.
4. **Link Autopsy (`POST /api/autopsy`)**  
   Extracts up to 60 unique outbound links from the full archived document (excluding `<nav>`, `<header>`, `<footer>`, `<script>`), probes them in progressive batches of 10 (max 6 concurrent probes per batch), and renders **Tombstones** for dead links (with archived copy buttons via `/wayback/available` when available) and heartbeat indicators for live links.
5. **Export & Share (`/r/<url>`)**  
   Download the resurrected page as Markdown (with YAML frontmatter via `turndown`), copy a citation-ready Internet Archive URL, or share a `/r/<url>` permalink that automatically runs the séance on load.

---

## How Kiro Was Used

Necrolink was developed for **Kiroween 2026** (Resurrection category + Best Student Project) using Kiro's spec-driven workflow, documented in [`docs/kiro-journey.md`](./docs/kiro-journey.md):

- **Steering Files (`.kiro/steering/`)**: Defined product goals, the 5-step séance UX, dark ritual design rules (`product.md`), archive.org politeness/timeout/sanitization constraints (`tech.md`), and pure `lib/` architecture (`structure.md`) before writing code.
- **Spec Workflow (`.kiro/specs/necrolink/`)**: Generated and refined `requirements.md` (EARS format, 2 rounds), `design.md` (architecture, sequence diagrams, 8 correctness properties, 2 rounds), and `tasks.md` (12 backend-first tasks).
- **Tasks 1–5 in Kiro + Tasks 6–12 Hand-Implemented to Spec**: Tasks 1–5 (scaffold, URL normalizer + SSRF guard, Wayback client, extraction + sanitization, vitals classifier) were built in Kiro until free-plan credits ran out; Tasks 6–12 were completed by hand following `.kiro/specs/necrolink/tasks.md` and `design.md` strictly.
- **Property-Based Testing (`fast-check`)**: Validates universal invariants including URL normalization idempotence, valid URL output, tracking parameter stripping, `pickSnapshot` selection, HTML sanitization safety, `rel="noopener noreferrer nofollow"` enforcement, Wayback image proxy rewriting, and `200` → `alive` autopsy classification.
- **Real-world probing (not Kiro hooks / MCP)**: Kiro hooks and MCP were *not* used. Instead, probing legacy Taiwanese & global dead URLs (`docs/demo-urls.md`) uncovered soft-death redirects, `limit=-300` CDX ordering, Big5 decoding, pre-`<!DOCTYPE>` `<meta refresh>` quirks, and `undici` `err.cause.code` DNS error shapes. Each finding became a Kiro prompt or a hand fix, logged in the journey.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router) + React 19 + TypeScript (strict) |
| Styling | Tailwind CSS v4 (dark ritual theme, `prefers-reduced-motion`, 320 px responsive) |
| Content Extraction | `@mozilla/readability` + `linkedom` |
| Security & Parsing | `sanitize-html` (allowlist), `tldts` (Public Suffix List), `node:net` `BlockList` |
| Markdown Export | `turndown` |
| Testing | Vitest 5 + `fast-check` (Property-Based Testing) |

---

## Local Development

No API keys are required.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser and try one of the built-in relic chips (`DMOZ Taiwan`, `wretch.cc blog`, or `blog.yam.com`).

### Verification Commands

```bash
npm test -- --run   # Run Vitest unit & property-based tests
npx tsc --noEmit    # Strict TypeScript check
npm run lint        # ESLint check
npm run build       # Production Next.js build
```

---

## Internet Archive Attribution & Fair Use

All historical snapshots and availability lookups are retrieved on demand from the [Internet Archive Wayback Machine](https://archive.org/web/) with a descriptive `User-Agent`, bounded timeouts, and polite concurrency limits. Necrolink does not permanently host or claim ownership over third-party archived content; every resurrected page prominently credits the original URL, snapshot timestamp, and direct Wayback Machine link.

---

## License

Licensed under the [MIT License](./LICENSE).
