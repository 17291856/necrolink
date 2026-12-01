# Kiro kickoff prompt

Open this folder in Kiro, start a new **Spec** session, and paste the prompt below.
Let Kiro generate `requirements.md` → `design.md` → `tasks.md`, review each one, then run the tasks.

---

Build Necrolink, described in the steering docs (product.md, tech.md, structure.md).

MVP scope for this spec, in priority order:
1. Summon screen: URL input, validation, and a "vitals" check that decides whether the URL is dead (HTTP 404/410/5xx, DNS failure, timeout, parked-domain page, or "soft death": a redirect to a different domain's homepage or search page). Same-domain http→https or www redirects count as alive. 401/403/429 count as "unknown", not dead. Use docs/demo-urls.md as test fixtures.
2. Séance timeline: fetch snapshots from the Wayback CDX API (status 200 only, collapsed per day), show them on a timeline, and auto-select the last good snapshot (skip near-empty redirect stubs). archive.org often returns 503/504: retry once with backoff and show a friendly error state.
3. Resurrection: fetch the raw snapshot (`id_` mode), extract the main content with Readability, sanitize it, rewrite relative links and images to archived URLs, and render it as a clean modern reading view with a header showing "last seen alive" date and a link to the original snapshot.
4. Link autopsy: classify every outbound link in the resurrected content as alive, dead-with-archive (offer the archived URL), dead, or unknown, with bounded concurrency. Show dead links as tombstones.
5. Export: download as Markdown, copy a citation-ready archive URL, and a shareable permalink route `/r/<url>`.

Acceptance criteria must include: works with no API keys; handles archive.org being slow (timeouts + friendly error states); all archived HTML is sanitized; mobile layout works; respects prefers-reduced-motion.

Include property-based tests for URL normalization and snapshot selection.
