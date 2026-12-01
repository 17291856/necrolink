# Requirements Document

## Introduction

Necrolink is a web application that accepts a dead or potentially-dead URL, checks whether it is still live, retrieves its archived snapshots from the Internet Archive (Wayback Machine), resurrects the page as a clean modern reading view, and runs an autopsy on every outbound link the page contained. The product targets researchers, developers, and Wikipedia/docs editors who follow citations and references that no longer work.

The MVP delivers five capabilities in priority order: (1) URL vitals check ("is it dead?"), (2) séance timeline of archived snapshots, (3) resurrection of the page as a sanitized, readable view, (4) link autopsy showing each outbound link's status, and (5) export and sharing.

## Glossary

- **System**: The Necrolink Next.js application as a whole.
- **Vitals_Checker**: The server-side API route (`/api/vitals`) responsible for probing a URL's live status and classifying it.
- **Seance_API**: The server-side API route (`/api/seance`) that queries the Wayback CDX API for archived snapshots.
- **Resurrector**: The server-side API route (`/api/resurrect`) that fetches a raw archived snapshot and transforms it into a clean reading view.
- **Autopsy_Engine**: The server-side API route (`/api/autopsy`) that classifies every outbound link in a resurrected page.
- **URL_Normalizer**: The pure function module (`lib/url.ts`) that normalizes and validates user-supplied URLs.
- **Wayback_Client**: The archive.org HTTP client module (`lib/wayback.ts`) used by all server routes.
- **Snapshot**: A single archived capture of a URL stored in the Internet Archive, identified by a timestamp string in `YYYYMMDDHHmmss` format.
- **Dead URL**: A URL that is no longer reachable due to DNS failure, an HTTP 4xx/5xx error, a timeout, or a soft-death redirect.
- **Soft-Dead URL**: A URL that redirects to a different registrable domain whose path is `/` or a known search/homepage pattern, indicating the original content is gone.
- **Alive URL**: A URL that returns a successful response, including same-domain HTTP→HTTPS or www redirects.
- **Unknown URL**: A URL that returns a 401, 403, or 429 status — not confirmed dead, possibly a live bot-blocking site.
- **Link_Status**: One of four values: `alive`, `dead`, `dead-with-archive`, or `unknown`.
- **Registrable_Domain**: The effective TLD+1 computed using the Public Suffix List (via the `tldts` package), so multi-level suffixes like `.com.tw` and `.co.uk` are handled correctly.
- **Séance_Timeline**: The UI component showing all available snapshots for a dead URL on a visual timeline.
- **Resurrected_Page**: The sanitized, readable rendering of an archived snapshot with rewritten links and images.
- **Tombstone**: A UI component representing a dead outbound link in the link autopsy section.

---

## Requirements

### Requirement 1: URL Input and Normalization

**User Story:** As a user, I want to paste any URL (with or without a scheme) into Necrolink and have it normalized, so that I can enter URLs in natural form without worrying about formatting.

#### Acceptance Criteria

1. WHEN a URL is submitted without a scheme, THE URL_Normalizer SHALL prepend `http://` before processing.
2. WHEN a URL contains tracking query parameters (e.g., `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `fbclid`, `gclid`), THE URL_Normalizer SHALL strip those parameters before lookup.
3. WHEN a URL contains an internationalized domain name (IDN), THE URL_Normalizer SHALL convert the domain to its ASCII punycode representation for archive.org queries.
4. WHEN a URL has a trailing slash and no path beyond the root, THE URL_Normalizer SHALL treat it as equivalent to the same URL without a trailing slash.
5. IF a submitted string cannot be parsed as a valid URL after normalization, THEN THE System SHALL return a validation error with a human-readable message and SHALL NOT proceed to the vitals check.
6. THE URL_Normalizer SHALL preserve the URL path, port, and non-tracking query parameters unchanged during normalization.
7. FOR ALL valid URLs `u`, normalizing `u` twice SHALL produce the same result as normalizing `u` once (idempotence property).

---

### Requirement 2: URL Vitals Check

**User Story:** As a user, I want Necrolink to tell me whether my URL is dead, alive, or unknown, so that I know whether resurrection is possible or necessary.

#### Acceptance Criteria

1. WHEN the vitals check is triggered, THE Vitals_Checker SHALL probe the URL with an HTTP HEAD request (falling back to GET) with an 8-second timeout and a descriptive `User-Agent` header.
2. WHEN the probe results in a DNS resolution failure, THE Vitals_Checker SHALL classify the URL as `dead` with reason `dns`.
3. WHEN the probe results in an HTTP 404 or 410 response, THE Vitals_Checker SHALL classify the URL as `dead` with reason `http-<status>`.
4. WHEN the probe results in an HTTP 5xx response, THE Vitals_Checker SHALL classify the URL as `dead` with reason `http-<status>`.
5. WHEN the probe times out after 8 seconds, THE Vitals_Checker SHALL classify the URL as `dead` with reason `timeout`.
6. WHEN the probe results in a redirect to a URL whose registrable domain differs from the original and whose path is `/` or matches a known search-page pattern, THE Vitals_Checker SHALL classify the URL as `dead` with reason `soft-dead`. THE Vitals_Checker SHALL use the `tldts` package to compute registrable domains for redirect comparison.
7. WHEN the probe results in a redirect that stays on the same registrable domain (e.g., HTTP→HTTPS or bare domain→www), THE Vitals_Checker SHALL classify the URL as `alive`.
8. WHEN the probe results in an HTTP 401, 403, or 429 response, THE Vitals_Checker SHALL classify the URL as `unknown`.
9. WHEN the probe results in a successful HTTP 200 response with no redirect, THE Vitals_Checker SHALL classify the URL as `alive`.
10. THE Vitals_Checker SHALL return a typed result `{ ok: true, data: VitalsResult } | { ok: false, reason: string }` and SHALL NOT throw unhandled exceptions.
11. WHEN the vitals classification is `alive` or `unknown`, THE System SHALL display an informational message indicating the URL appears reachable and SHALL offer a clearly labeled option to "look up archives anyway" that proceeds to the séance timeline.

---

### Requirement 3: Séance Timeline

**User Story:** As a user, I want to see a timeline of archived snapshots for a dead URL, so that I can understand when the page was last alive and choose which snapshot to resurrect.

#### Acceptance Criteria

1. WHEN a URL is classified as `dead` or `soft-dead`, THE Seance_API SHALL query the Wayback CDX API with `filter=statuscode:200` and `collapse=timestamp:8` to retrieve daily snapshots.
2. WHEN a snapshot is auto-selected and its resurrection yields fewer than 200 characters of extracted content, THE Seance_API SHALL automatically try up to 2 earlier snapshots in descending order before falling back. Note: the CDX `length` field is the compressed record size, so the 500-byte filter is an approximation.
3. WHEN snapshots are available, THE Seance_API SHALL auto-select the most recent snapshot that passes the size filter as the default resurrection candidate.
4. WHEN the CDX API returns a 503 or 504 response, THE Wayback_Client SHALL retry the request exactly once after a 1-second delay before returning an error.
5. IF the CDX API is unavailable after one retry, THEN THE System SHALL display a friendly error state ("the spirits are restless, try again") and SHALL NOT show a blank screen.
6. WHEN no snapshots exist for a URL, THE System SHALL display an empty-state message indicating no archives were found and SHALL NOT proceed to resurrection.
7. WHEN snapshots are available, THE Seance_API SHALL return the snapshot list sorted by timestamp in descending order (most recent first).
8. THE Seance_API SHALL limit the CDX query to the most recent 300 daily snapshots.
9. THE Seance_API SHALL return results as a typed `{ ok: true, data: Snapshot[] } | { ok: false, reason: string }` and SHALL NOT throw unhandled exceptions.
10. FOR ALL snapshot lists returned by the Seance_API, every snapshot in the list SHALL have HTTP status 200 and the auto-selected default snapshot SHALL yield at least 200 characters of extracted text content (snapshot validity property).

---

### Requirement 4: Resurrection

**User Story:** As a user, I want Necrolink to fetch and display the archived snapshot as a clean, readable page, so that I can read the original content without dealing with broken images and 1990s layouts.

#### Acceptance Criteria

1. WHEN a snapshot is selected for resurrection, THE Resurrector SHALL fetch the raw archived content using the `id_` Wayback URL format (`https://web.archive.org/web/<timestamp>id_/<original-url>`) with a 20-second timeout.
2. WHEN raw HTML is fetched, THE Resurrector SHALL extract the main article content using `@mozilla/readability` via `linkedom`.
3. WHEN readability extraction succeeds, THE Resurrector SHALL sanitize the extracted HTML using DOMPurify with an explicit allowlist of safe tags and attributes on the server side, as described in Requirement 7.
4. THE Resurrector SHALL rewrite ALL image `src` attributes (both relative and absolute) to use the Wayback image proxy format: `https://web.archive.org/web/<timestamp>im_/<original-src-url>`, so that images are served from the archive rather than the dead host.
5. THE Resurrector SHALL rewrite same-site `href` link attributes to their corresponding archived Wayback URL (`https://web.archive.org/web/<timestamp>/<original-href-url>`), so that nothing in the rendered page points to the dead host and there is no mixed content.
6. WHEN the resurrected page is rendered, THE System SHALL display a header showing the original URL, the snapshot date formatted as a human-readable "last seen alive" date, and a direct link to the original Wayback snapshot.
7. IF the Resurrector fails to extract meaningful content via readability (empty or under 200 characters), THEN THE System SHALL display the sanitized raw body as a fallback rather than showing an error.
8. IF fetching the snapshot returns an HTTP error or times out, THEN THE Resurrector SHALL return `{ ok: false, reason: 'fetch-failed' }` and THE System SHALL show a friendly error message.
9. THE Resurrector SHALL return a typed `{ ok: true, data: ResurrectedPage } | { ok: false, reason: string }` and SHALL NOT throw unhandled exceptions.

---

### Requirement 5: Link Autopsy

**User Story:** As a user, I want to see the status of every outbound link in the full archived page (not just the Readability extract), so that I can understand which references are still alive and find archived copies of the dead ones — including link-dense directory pages like dmoz.org.

#### Acceptance Criteria

1. WHEN a page is resurrected, THE Autopsy_Engine SHALL extract all unique outbound `href` links from the full sanitized archived document (excluding `<nav>`, `<header>`, `<footer>`, and `<script>` elements) that have an `http` or `https` scheme and a different registrable domain from the original URL. THE Autopsy_Engine SHALL use the `tldts` package to determine whether a link is outbound.
2. THE Autopsy_Engine SHALL check at most 60 outbound links per page and SHALL ignore surplus links beyond that cap.
3. THE Autopsy_Engine SHALL accept a `batch` parameter (array of up to 10 URLs) per `/api/autopsy` request so the client can drive progressive rendering without a single serverless request exceeding approximately 25 seconds.
4. THE System SHALL render tombstones and heartbeat indicators progressively as each batch result arrives, rather than waiting for all links to complete.
5. THE Autopsy_Engine SHALL reuse the Vitals_Checker logic (including redirect classification rules) for each individual link check.
6. THE Autopsy_Engine SHALL check outbound links with a maximum concurrency of 6 simultaneous requests.
7. WHEN an outbound link is reachable with a 200 response, THE Autopsy_Engine SHALL classify it as `alive`.
8. WHEN an outbound link returns a DNS failure, 404, 410, 5xx, or timeout, THE Autopsy_Engine SHALL query the Wayback CDX API for that link's most recent HTTP 200 snapshot.
9. WHEN a dead outbound link has an archived snapshot, THE Autopsy_Engine SHALL classify it as `dead-with-archive` and SHALL include the archived URL in the result.
10. WHEN a dead outbound link has no archived snapshot, THE Autopsy_Engine SHALL classify it as `dead`.
11. WHEN an outbound link returns a 401, 403, or 429 response, THE Autopsy_Engine SHALL classify it as `unknown`.
12. WHEN the link autopsy completes, THE System SHALL render dead and dead-with-archive links as Tombstone components and alive links with a "heartbeat" indicator.
13. THE Autopsy_Engine SHALL return typed results `{ url: string, status: LinkStatus, archiveUrl?: string }[]` and SHALL NOT throw unhandled exceptions for individual link failures.

---

### Requirement 6: Export and Sharing

**User Story:** As a user, I want to export the resurrected content and share a permalink, so that I can cite it in my work and send it to others.

#### Acceptance Criteria

1. WHEN a page is resurrected, THE System SHALL provide a button to download the extracted article content as a Markdown file.
2. WHEN a page is resurrected, THE System SHALL provide a button to copy a citation-ready URL in the form `https://web.archive.org/web/<timestamp>/<original-url>`.
3. THE System SHALL generate a shareable permalink for each resurrected page at the route `/r/<url>` where `<url>` is the percent-encoded original URL.
4. WHEN the permalink route `/r/<url>` is loaded, THE System SHALL automatically trigger the vitals check, fetch the default snapshot, and render the resurrected page without requiring further user interaction.
5. WHEN the Markdown download is triggered, THE System SHALL include the page title, the "last seen alive" date, the original URL, the citation archive URL, and the article body in the exported file.

---

### Requirement 7: Sanitization and Security

**User Story:** As a user, I want to know that all archived HTML is sanitized before it reaches my browser, so that old pages with scripts or malicious content cannot harm me.

#### Acceptance Criteria

1. THE Resurrector SHALL sanitize all archived HTML using DOMPurify with an explicit allowlist of safe tags and attributes on the server side, rather than a hand-written blocklist.
2. THE Resurrector SHALL additionally strip `<style>`, `<link>`, `<meta>`, and `<base>` elements, and all `style` attributes, from archived HTML.
3. THE Resurrector SHALL add `rel="noopener noreferrer nofollow"` to all `<a>` elements in the sanitized output.
4. THE Resurrector SHALL remove all `<script>`, `<noscript>`, `on*` event-handler attributes, `javascript:` scheme `href` and `src` values, `<iframe>`, `<frame>`, `<frameset>`, `<object>`, `<embed>`, and `<form>` elements from archived HTML (these are covered by DOMPurify's allowlist but must be explicit).

---

### Requirement 8: SSRF Protection

**User Story:** As a system operator, I want Necrolink to reject URLs that could cause server-side request forgery, so that the app cannot be used to probe internal infrastructure.

#### Acceptance Criteria

1. THE System SHALL only accept `http` and `https` schemes in user-submitted URLs; any other scheme SHALL result in a validation error.
2. THE Vitals_Checker SHALL reject requests where the target hostname resolves to a loopback address (127.0.0.0/8, ::1), a private address (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16), a link-local address (169.254.0.0/16, fe80::/10), or a cloud metadata address (169.254.169.254).
3. THE Vitals_Checker SHALL follow at most 5 redirect hops; any chain exceeding 5 hops SHALL be classified as `dead` with reason `redirect-loop`.
4. THE Autopsy_Engine SHALL apply the same SSRF checks to all outbound link probes.

---

### Requirement 9: Performance and Reliability

**User Story:** As a user, I want Necrolink to respond promptly and not silently fail when archive.org is slow, so that I can trust the tool even when external services are unreliable.

#### Acceptance Criteria

1. THE Wayback_Client SHALL set a 20-second timeout on CDX API queries and snapshot fetches (Seance_API and Resurrector).
2. THE Vitals_Checker and Autopsy_Engine SHALL use an 8-second timeout for live-site probes and outbound link checks.
3. All Next.js route handlers SHALL set `export const maxDuration = 60` to allow up to 60 seconds of execution on Vercel.
4. THE Wayback_Client SHALL send a descriptive `User-Agent` header identifying the application on all requests to archive.org.
5. THE Wayback_Client SHALL cache successful CDX API responses in memory for the lifetime of the server process to avoid redundant requests.
6. WHEN any archive.org request fails with a 503 or 504 response, THE Wayback_Client SHALL retry the request exactly once after a 1-second delay.
7. WHEN archive.org is unavailable or slow, THE System SHALL display a thematic friendly error state rather than a blank page or unhandled exception.
8. THE Autopsy_Engine SHALL enforce a maximum of 6 concurrent outbound-link checks at any time.

---

### Requirement 10: Responsive Design and Accessibility

**User Story:** As a user on any device, I want Necrolink to work well on mobile and respect my motion preferences, so that the experience is comfortable regardless of how I access it.

#### Acceptance Criteria

1. THE System SHALL render a usable layout on viewports as narrow as 320 px without horizontal scrolling.
2. WHEN a user's device reports `prefers-reduced-motion: reduce`, THE System SHALL disable or substitute all CSS transitions, keyframe animations, and JavaScript-driven animations with static equivalents.
3. THE System SHALL maintain a color-contrast ratio of at least 4.5:1 between body text and its background on all rendered views.
4. THE System SHALL provide visible focus indicators for all interactive elements (inputs, buttons, links).

---

### Requirement 11: Themed UI and Onboarding

**User Story:** As a user (and judge), I want Necrolink to have a cohesive dark ritual theme with purposeful animations and instant-demo entry points, so that the experience is memorable and the app is easy to evaluate.

#### Acceptance Criteria

1. THE System SHALL display a summoning animation (thematic, e.g., a ritual circle or candle flicker) during each loading stage — vitals check, séance timeline fetch, resurrection, and autopsy — with a visible label identifying the current stage.
2. WHEN `prefers-reduced-motion: reduce` is active, THE System SHALL substitute all animations with static loading indicators.
3. THE Séance_Timeline component SHALL render snapshots grouped by year on a visual timeline so the user can see the site's archival history at a glance.
4. THE System SHALL render dead and dead-with-archive links as Tombstone cards (showing the original URL and offering the archive link if available) and alive links with a "heartbeat" pulse indicator.
5. THE System SHALL display a "last seen alive" header on every resurrected page showing the snapshot date and original URL.
6. THE landing page (Summon screen) SHALL include at least three one-click example chips — DMOZ Taiwan (`http://www.dmoz.org/Regional/Asia/Taiwan/`), wretch.cc blog (`http://www.wretch.cc/blog/`), and blog.yam.com (`http://blog.yam.com/`) — that pre-fill the URL input so judges can try the app instantly without typing.
7. THE System SHALL maintain a color-contrast ratio of at least 4.5:1 between body text and its background across the dark ritual theme on all views.

---

### Requirement 12: Property-Based Test Coverage

**User Story:** As a developer, I want property-based tests for the URL normalizer and snapshot selector, and unit tests with mocked network calls for all classifiers, so that edge cases are caught automatically without requiring a live internet connection.

#### Acceptance Criteria

1. THE URL_Normalizer test suite SHALL include a property that verifies normalizing any valid URL twice produces the same result as normalizing it once (idempotence).
2. THE URL_Normalizer test suite SHALL include a property that verifies the normalized form of any valid URL is itself a valid URL.
3. THE Seance_API test suite SHALL include a property that verifies the auto-selected default snapshot always has HTTP status 200 and yields at least 200 characters of extracted text content, for any non-empty list of mixed snapshots.
4. THE URL_Normalizer test suite SHALL include example-based tests for each URL in `docs/demo-urls.md` verifying the expected normalized form.
5. THE Vitals_Checker test suite SHALL include example-based tests for each URL in `docs/demo-urls.md` verifying the expected vitals classification.
6. THE Vitals_Checker test suite SHALL mock all network calls (using Vitest's mock or a similar mechanism) based on the demo-urls.md fixture table, so no test requires a live internet connection.
7. THE Autopsy_Engine test suite SHALL mock all network calls, covering at least the `alive`, `dead`, `dead-with-archive`, and `unknown` classification paths.
8. THE Seance_API test suite SHALL mock all CDX API responses.
