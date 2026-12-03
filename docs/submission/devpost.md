# Devpost submission text (paste section by section)

**Project name:** Necrolink
**Tagline (≤60 chars):** Resurrect dead links. Autopsy the rest.
**Category:** Resurrection (+ Best Student Project)
**Live demo:** https://necrolink-alpha.vercel.app
**Code:** https://github.com/17291856/necrolink (MIT)
**Video:** https://youtu.be/A1azjaSbrIM

## Inspiration
Links die quietly. DMOZ, the directory that organised the early web, shut down in 2017. Every page that linked to it, and every page it linked to, now ends in an error. The Internet Archive has most of that history, but getting from "404" to "readable page" is slow and awkward, and nobody tells you which of the other links on the page are dead too. I grew up on the Taiwanese web of Wretch, Yam and Kimo, so I wanted a tool that treats dead links as something to resurrect, not just report.

## What it does
Paste a dead URL and Necrolink runs a five-step ritual:
1. **Vitals**: is it really dead? It detects DNS failure, 404/410/5xx, timeouts, redirect loops, and *soft death* (a site that redirects you to someone else's homepage or search page, like wretch.cc to Yahoo). 403 and 429 count as "unknown", not dead, because live sites block bots.
2. **Séance**: lists up to 300 Wayback Machine captures on a timeline grouped by year.
3. **Resurrection**: fetches the raw snapshot, decodes old encodings (Big5), extracts the readable content, sanitizes it, and rewrites links and images. If the newest capture is an empty redirect stub, it falls back to earlier ones.
4. **Autopsy**: probes every outbound link on the page and marks each one alive, dead, dead-with-archive (with a "View archived version" button) or unknown. Results appear progressively as tombstones.
5. **Export**: Markdown download with a YAML header (original URL, last-seen-alive date, archive URL), a copyable citation link, and a permalink that re-runs the whole flow.

Demo: DMOZ Taiwan as it looked on 10 January 2007. Of its first ten outbound links (the search engines it recommended), seven are dead today.

## How we built it
Next.js 16 (App Router), React 19, TypeScript strict, Tailwind 4. Backend logic lives in pure `lib/` modules (URL normalising, SSRF guard, Wayback client, extraction with Readability and linkedom, `sanitize-html`, vitals classifier) with thin route handlers on top. 118 Vitest tests, including fast-check property tests. Deployed on Vercel. No API keys; the only data source is the Internet Archive, called politely (User-Agent, timeouts, caching, one retry).

## How we used Kiro
- **Steering** (`.kiro/steering/`): product, tech and structure docs written before any code, after probing real dead sites so the rules (soft death, 403 is not dead, Big5) came from data.
- **Spec workflow** (`.kiro/specs/necrolink/`): requirements in EARS format, design with 8 correctness properties, and a 12-task plan. Each document went through two review rounds. For example, my review of the first requirements found that Readability would strip the link lists the autopsy needs, and that 60 probes would blow the serverless time limit. Kiro applied a 12-point revision.
- **Task execution**: Kiro built tasks 1 to 5 (scaffold, URL normaliser and SSRF guard, Wayback client, extraction and sanitization, vitals classifier), usually with sub-agents. I reviewed every task against hostile inputs and real archived pages, then sent findings back as prompts. Kiro fixed, among others, a scheme check that accepted `ftp://` and mangled `HTTP://`, an SSRF guard that missed IPv4-mapped IPv6, a Big5 decoding bug, and several linkedom crashes.
- **Property-based testing**: fast-check properties for URL idempotence, sanitization safety, and snapshot selection. A review insight worth sharing: a property is only as strong as its generator, and a mock that does not match the real error shape tests nothing. Two of Kiro's tests passed while the code was wrong for exactly those reasons.
- **Honest note**: my free Kiro credits ran out during task 5 and the hackathon credits did not arrive in time. I finished tasks 6 to 12 by hand, following the same Kiro-generated spec and task list, and logged it all in `docs/kiro-journey.md`. I did not use Kiro hooks or MCP.

## Challenges
- **Real data disagrees with mocks.** Live runs found that Node's `fetch` puts DNS error codes on `err.cause.code`, that the CDX parameter `limit=300` returns the *oldest* 300 captures (it needs `-300`), and that the last capture of blog.yam.com has a `<meta refresh>` before `<!DOCTYPE>`, which broke the HTML parser.
- **archive.org is slow.** Some snapshots took over 20 seconds, so everything has timeouts, a fallback to earlier captures, and progressive UI.
- **Safety.** The tool fetches arbitrary URLs and renders archived HTML, so it has an SSRF guard (checked on every redirect hop) and server-side allowlist sanitization.

## Accomplishments
Live probing against 14 real dead and live sites, 14 of 14 classified correctly. 118 passing tests. A page that tells you not just "this link is dead" but what it said, and which of its friends are dead too.

## What we learned
Review is the real work when an agent writes the code. The best bugs were found by running the output on real, old, messy web pages, not by reading it.

## What's next
Browser extension that resurrects a link on a 404 page, bulk checking of a whole site's links, a Chinese UI, and support for other archives (archive.today, national libraries).

## Built with
Kiro, Next.js, React, TypeScript, Tailwind CSS, Vitest, fast-check, Mozilla Readability, linkedom, sanitize-html, tldts, turndown, Vercel, Internet Archive Wayback Machine

## Student Project bonus (fill in yourself, I do not know these)
- School email: <YOUR SCHOOL EMAIL>
- School name (English): <SCHOOL>
- Year / degree: <YEAR, DEPARTMENT>
- LinkedIn: <URL>
