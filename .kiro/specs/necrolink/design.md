# Design Document

## Overview

Necrolink is a Next.js (latest, as installed by create-next-app) App Router application that accepts a potentially-dead URL, classifies its live status, retrieves archived snapshots from the Internet Archive (Wayback Machine), resurrects the page as a sanitized modern reading view, and runs an outbound-link autopsy. It runs entirely on Vercel's free tier with no database and no authentication.

The five core capabilities map directly to five server-side API route handlers — vitals, seance, resurrect, autopsy, and the shared utility libraries that underpin them. All archive.org calls are made server-side because the CDX API does not send CORS headers.

**Design goals:**
- Every network-touching function returns a typed discriminated union `{ ok: true, data: T } | { ok: false, reason: string }` and never throws unhandled exceptions.
- The URL normalization layer is a pure function module so it can be property-tested without any framework dependencies.
- All archived HTML is sanitized on the server before any content reaches the client.
- SSRF protections are layered: scheme check at normalization time, DNS-based IP check before every outbound fetch, and a redirect-hop counter capped at 5.

---

## Architecture

### System Architecture Diagram

```mermaid
graph TD
    Browser["Browser (Client)"]

    subgraph "Next.js App on Vercel"
        SummonPage["app/page.tsx\nSummon Screen"]
        ResurrectPage["app/r/[...url]/page.tsx\nResurrected Page View"]

        subgraph "API Route Handlers"
            VitalsRoute["app/api/vitals/route.ts"]
            SeanceRoute["app/api/seance/route.ts"]
            ResurrectRoute["app/api/resurrect/route.ts"]
            AutopsyRoute["app/api/autopsy/route.ts"]
        end

        subgraph "lib/ (pure, testable)"
            URLLib["lib/url.ts\nNormalizer + SSRF"]
            WaybackLib["lib/wayback.ts\nHTTP client + cache"]
            ExtractLib["lib/extract.ts\nReadability + sanitize-html"]
            AutopsyLib["lib/autopsy.ts\nLink classifier"]
        end

        subgraph "components/"
            Candle["Candle.tsx"]
            Tombstone["Tombstone.tsx"]
            Timeline["Timeline.tsx"]
            ResurrectedArticle["ResurrectedArticle.tsx"]
        end
    end

    InternetArchive["Internet Archive\nCDX API + Wayback snapshots"]
    LiveWeb["Live Web\n(for vitals probe)"]

    Browser -->|"User submits URL"| SummonPage
    Browser -->|"Permalink load"| ResurrectPage
    SummonPage -->|"fetch /api/vitals"| VitalsRoute
    SummonPage -->|"fetch /api/seance"| SeanceRoute
    SummonPage -->|"fetch /api/resurrect"| ResurrectRoute
    SummonPage -->|"batch fetch /api/autopsy"| AutopsyRoute
    ResurrectPage -->|"fetch /api/vitals + /api/seance + /api/resurrect"| VitalsRoute

    VitalsRoute --> URLLib
    VitalsRoute --> WaybackLib
    VitalsRoute -->|"DNS resolve + HTTP probe"| LiveWeb
    SeanceRoute --> WaybackLib
    SeanceRoute -->|"CDX query"| InternetArchive
    ResurrectRoute --> WaybackLib
    ResurrectRoute --> ExtractLib
    ResurrectRoute -->|"Snapshot fetch"| InternetArchive
    AutopsyRoute --> AutopsyLib
    AutopsyLib --> URLLib
    AutopsyLib -->|"HTTP probe per link"| LiveWeb
    AutopsyLib -->|"CDX query for dead links"| InternetArchive
```

### Request Data Flow (happy path)

```mermaid
sequenceDiagram
    participant B as Browser
    participant V as /api/vitals
    participant S as /api/seance
    participant R as /api/resurrect
    participant A as /api/autopsy
    participant IA as Internet Archive
    participant LW as Live Web

    B->>V: POST {url}
    V->>LW: HEAD (8s timeout, redirect: manual)
    LW-->>V: 404 / DNS fail / redirect / 405/403/501
    Note over V,LW: If HEAD returns 405, 403, or 501 (or TCP-level failure), retry with GET
    V-->>B: {ok:true, data: {status:'dead', reason:'dns'}}

    B->>S: GET /api/seance?url=...
    S->>IA: CDX query (limit=-300 = latest 300, filter=statuscode:200)
    IA-->>S: JSON snapshot list
    S-->>B: {ok:true, data:{snapshots:[...], selected:{...}}}

    Note over B,R: Client passes selected.timestamp to /api/resurrect
    B->>R: GET /api/resurrect?url=...&ts=...
    R->>IA: GET web/<ts>id_/<url> (20s timeout, up to 3 attempts with 50s total budget)
    IA-->>R: raw HTML
    R->>R: Readability + sanitize-html + link rewrite + outbound link extraction
    R-->>B: {ok:true, data: ResurrectedPage (includes outboundLinks[], timestamp)}

    Note over B,A: Client batches ResurrectedPage.outboundLinks into POST /api/autopsy calls (10 per batch)
    loop for each batch of 10 outbound links from ResurrectedPage.outboundLinks
        B->>A: POST {urls:[...], originalUrl, timestamp}
        A->>LW: parallel HEAD probes (max 6 concurrent)
        A->>IA: CDX lookup for each dead link
        A-->>B: {ok:true, data: AutopsyResult[]}
    end
```

---

## Components and Interfaces

### TypeScript Interfaces

```typescript
// lib/url.ts
export type NormalizeResult =
  | { ok: true; url: string }
  | { ok: false; reason: string };

// API shared discriminated union
export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: string };

// Vitals
export type VitalsStatus = 'alive' | 'dead' | 'unknown';
export type DeadReason =
  | 'dns'
  | `http-${number}`
  | 'timeout'
  | 'soft-dead'
  | 'redirect-loop'
  | 'ssrf-blocked';
export interface VitalsResult {
  status: VitalsStatus;
  reason?: DeadReason;
  finalUrl?: string; // resolved URL after redirects
}

// Seance
export interface Snapshot {
  timestamp: string;   // 'YYYYMMDDHHmmss'
  url: string;         // the CDX original URL
  length: number;      // compressed record size (bytes), approximation only
}
export interface SeanceResult {
  snapshots: Snapshot[];
  selected: Snapshot;  // auto-selected best candidate
}

// Resurrect
export interface ResurrectedPage {
  title: string;
  content: string;          // sanitized HTML string (Readability extract or raw fallback)
  snapshotDate: string;     // ISO-8601 date string
  originalUrl: string;
  archiveUrl: string;       // https://web.archive.org/web/<ts>/<url>
  timestamp: string;        // 14-digit snapshot timestamp actually used
  extractedCharCount: number;
  outboundLinks: string[];  // deduped outbound hrefs (eTLD+1 ≠ originalUrl), capped at 60, extracted server-side from the FULL sanitized archived document (minus nav/header/footer)
}

// Autopsy
export type LinkStatus = 'alive' | 'dead' | 'dead-with-archive' | 'unknown';
export interface AutopsyBatchRequest {
  urls: string[];       // 1–10 URLs per batch
  originalUrl: string;  // used to filter outbound vs same-site
  timestamp: string;    // snapshot timestamp for archive link construction
}
export interface AutopsyResult {
  url: string;
  status: LinkStatus;
  archiveUrl?: string;  // present when status === 'dead-with-archive'
}
```

### API Route Handler Contracts

| Endpoint | Method | Request | Success response `data` |
|---|---|---|---|
| `/api/vitals` | `POST` | `{ url: string }` | `VitalsResult` |
| `/api/seance` | `GET` | `?url=<encoded>` | `SeanceResult` |
| `/api/resurrect` | `GET` | `?url=<encoded>&ts=<timestamp>` | `ResurrectedPage` (includes `outboundLinks[]` and `timestamp`) |
| `/api/autopsy` | `POST` | `AutopsyBatchRequest` | `AutopsyResult[]` |

All route handlers export `export const maxDuration = 60` and return `ApiResult<T>` JSON. No handler throws; all errors are captured and returned as `{ ok: false, reason: string }`.

> **Next.js 15+ compatibility:** In Next.js 15 and later, `params` and `searchParams` in route handlers and page components are Promises and must be awaited. Example: `const { url } = await params`. The `/r/[...url]` page reconstructs the original URL by joining the slug segments with `/` and repairing the collapsed `http:/` → `http://` (a URL slug split on `/` will produce `['http:', 'example.com', 'path']`, so join with `/` then replace the first occurrence of `http:/` that is not `http://` with `http://`).

### Component Hierarchy

```mermaid
graph TD
    SummonPage["app/page.tsx (Summon Screen)"]
    ResurrectView["app/r/[...url]/page.tsx"]

    SummonPage --> UrlInput["UrlInput (controlled input + submit)"]
    SummonPage --> ExampleChips["ExampleChips (3 one-click URLs)"]
    SummonPage --> CandleLoader["Candle (loading stage indicator)"]
    SummonPage --> TimelineComp["Timeline (snapshot list)"]
    SummonPage --> ResurrectedArticleComp["ResurrectedArticle"]
    SummonPage --> AutopsySection["AutopsySection (progressive)"]
    AutopsySection --> TombstoneCard["Tombstone (dead link card)"]
    AutopsySection --> HeartbeatDot["HeartbeatDot (alive link indicator)"]

    ResurrectView --> CandleLoader
    ResurrectView --> TimelineComp
    ResurrectView --> ResurrectedArticleComp
    ResurrectView --> AutopsySection
```

#### Component Descriptions

**`Candle.tsx`**
Displays a thematic loading state during each of the four main network stages. Accepts a `stage` prop (`'vitals' | 'seance' | 'resurrect' | 'autopsy'`) and a `label` string. Renders a rotating ritual-circle SVG with a stage label underneath. When `prefers-reduced-motion: reduce` is active, replaces the rotation animation with a static opacity-pulsed indicator. Uses Tailwind `animate-spin` gated by a media query class.

**`Tombstone.tsx`**
Represents a single dead outbound link in the autopsy section. Shows a skull icon, the truncated original URL, and — when `status === 'dead-with-archive'` — a "View archived version" button linking to `archiveUrl`. Props: `result: AutopsyResult`.

**`Timeline.tsx`**
Renders the séance snapshot list grouped by year. Each year is a horizontal row of clickable snapshot dots. On mobile it scrolls horizontally. Accepts `snapshots: Snapshot[]` and `selected: Snapshot`, emits `onSelect(snapshot: Snapshot)`. Uses Tailwind `overflow-x-auto`.

**`ResurrectedArticle.tsx`**
Renders the sanitized HTML content inside a `max-w-prose` container with a "last seen alive" header bar showing the original URL and formatted snapshot date. Accepts `page: ResurrectedPage`. Renders `content` via `dangerouslySetInnerHTML` — safe because the HTML has already been sanitize-html–sanitized on the server.

Markdown export uses the `turndown` package to convert the sanitized HTML `content` field of `ResurrectedPage` to Markdown. The exported file prepends a YAML-like header block with `title`, `originalUrl`, `lastSeenAlive` (snapshot date), and `archiveUrl` before the converted body.

---

## Data Models

### URL Normalization Pipeline

```mermaid
flowchart LR
    Raw["raw user input"]
    SchemeCheck{"has http/https\nscheme?"}
    Prepend["prepend http://"]
    ParseURL["URL.parse()"]
    Valid{"parseable?"}
    StripTracking["strip utm_*, fbclid, gclid"]
    IDN["convert IDN domain\nto punycode"]
    TrailingSlash["normalize trailing slash\n(root-only)"]
    Output["normalized URL string"]
    Error["{ ok:false, reason }"]

    Raw --> SchemeCheck
    SchemeCheck -- no --> Prepend --> ParseURL
    SchemeCheck -- yes --> ParseURL
    ParseURL --> Valid
    Valid -- no --> Error
    Valid -- yes --> StripTracking --> IDN --> TrailingSlash --> Output
```

**Tracking parameters stripped:** `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `fbclid`, `gclid`.

**IDN handling:** Use the WHATWG `URL` constructor which natively converts IDN hostnames to punycode ASCII form in Node.js environments.

**Trailing slash:** A URL with path `/` or empty path is normalized to have no trailing slash (i.e., `http://example.com/` → `http://example.com`).

**Idempotence:** `normalize(normalize(u)) === normalize(u)` for all valid inputs. This is verified by a property-based test.

### Wayback Client Caching Model

```mermaid
flowchart LR
    CallerA["Seance_API caller"]
    CallerB["Autopsy_Engine caller"]
    Cache["In-memory Map\ncacheKey → {data, fetchedAt}"]
    CDX["CDX API\narchive.org"]

    CallerA -- "cdxFetch(url)" --> Cache
    CallerB -- "cdxFetch(url)" --> Cache
    Cache -- "cache miss" --> CDX
    CDX -- "200 OK" --> Cache
    Cache -- "cache hit" --> CallerA
    Cache -- "cache hit" --> CallerB
```

Cache key: `cdx:<normalized-url>`. The cache is a module-level `Map<string, CacheEntry>` that lives for the process lifetime (Vercel serverless warm instance). No TTL is applied — this is acceptable for a hackathon-scoped MVP because archived snapshot lists do not change frequently.

### Snapshot Selection in /api/resurrect

The fallback logic ("under 200 chars → try up to 2 earlier snapshots") lives entirely in `/api/resurrect`, not `/api/seance`.

**`/api/seance`** is responsible only for: querying the CDX API, filtering, sorting, and returning the full snapshot list plus the newest snapshot as `selected`. It does NOT attempt resurrection or content-length checks.

**`/api/resurrect`** receives `url` and `ts` (the timestamp to start from, typically `selected.timestamp` returned by `/api/seance`). It applies the following algorithm:

```mermaid
flowchart TD
    Start["receive url + ts\nbudget = 50s"]
    FetchSnap["fetch web/<ts>id_/<url>\n(timeout = min(20s, remaining budget))"]
    DeductTime["deduct actual elapsed from budget"]
    ContentCheck{"extracted chars\n≥ 200?"}
    Done["return ResurrectedPage\n(with timestamp = ts used)"]
    Fallback{"tried < 3 total\nAND budget > 0?"}
    ReadCache["read CDX cache from lib/wayback.ts\n(no extra network call)"]
    NextTS["find next earlier timestamp\nin cached snapshot list"]
    RawFallback["return sanitized raw body\n(no Readability, timestamp = last ts tried)"]

    Start --> FetchSnap --> DeductTime --> ContentCheck
    ContentCheck -- yes --> Done
    ContentCheck -- no --> Fallback
    Fallback -- yes --> ReadCache --> NextTS --> FetchSnap
    Fallback -- no --> RawFallback
```

**Time-budget logic:** The budget starts at 50 seconds (leaving 10 s headroom before `maxDuration = 60`). Each snapshot fetch is given `min(20 s, remaining budget)` as its timeout. The actual elapsed time for each fetch is deducted from the budget. If the budget reaches 0 before 3 attempts complete, the algorithm falls back to the sanitized raw body immediately.

**CDX cache read:** `/api/resurrect` reads the cached CDX list for the URL from `lib/wayback.ts`'s in-memory cache (populated by `/api/seance`'s earlier CDX query). No additional network call is made. If the cache is cold (permalink load path), `/api/resurrect` triggers a CDX fetch internally before beginning snapshot attempts.

### Extraction and Sanitization Pipeline

```mermaid
flowchart TD
    RawHTML["raw archived HTML\n(from Wayback id_ URL)"]
    Parse["linkedom: new DOMParser().parseFromString(html, 'text/html')"]
    Readability["@mozilla/readability: new Readability(doc).parse()"]
    ReadCheck{"article.textContent\n≥ 200 chars?"}
    UseArticle["use article.content"]
    UseRaw["use doc.body.innerHTML\n(raw fallback)"]
    Sanitize["sanitize-html(html, SANITIZE_CONFIG)"]
    StripExtra["<style>,<link>,<meta>,<base> not in allowedTags\n→ stripped automatically; style= not in allowedAttributes\n→ stripped automatically"]
    AddRel["transformTags 'a': add rel='noopener noreferrer nofollow'\n(configured in SANITIZE_CONFIG)"]
    RewriteImg["rewrite <img src>\n→ web.archive.org/web/<ts>im_/<src>"]
    RewriteHref["rewrite same-site <a href>\n→ web.archive.org/web/<ts>/<href>"]
    ExtractOutbound["linkedom parse full document\nremove <nav>,<header>,<footer>,<script>\nextract unique outbound hrefs (eTLD+1 ≠ originalUrl)\ncap at 60 → ResurrectedPage.outboundLinks"]
    Output["sanitized HTML string + outboundLinks[]\nin ResurrectedPage"]

    RawHTML --> Parse --> Readability --> ReadCheck
    ReadCheck -- yes --> UseArticle --> Sanitize
    ReadCheck -- no --> UseRaw --> Sanitize
    Sanitize --> StripExtra --> AddRel --> RewriteImg --> RewriteHref --> ExtractOutbound --> Output
```

**`sanitize-html` config (server-side):**

```typescript
import sanitizeHtml from 'sanitize-html';

const SANITIZE_CONFIG: sanitizeHtml.IOptions = {
  allowedTags: [
    'p','h1','h2','h3','h4','h5','h6',
    'a','ul','ol','li','blockquote','pre','code',
    'strong','em','b','i','u','s',
    'table','thead','tbody','tr','th','td',
    'img','figure','figcaption','dl','dt','dd',
    'hr','br','span','div','section','article',
  ],
  allowedAttributes: {
    'a': ['href', 'title'],
    'img': ['src', 'alt', 'title', 'width', 'height'],
    'td': ['colspan', 'rowspan'],
    'th': ['colspan', 'rowspan'],
  },
  allowedSchemes: ['http', 'https'],
  transformTags: {
    'a': (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, rel: 'noopener noreferrer nofollow' },
    }),
  },
  // <style>, <link>, <meta>, <base> are not in allowedTags, so sanitize-html strips them automatically.
  // style attributes are not in allowedAttributes, so they are stripped.
};
```

No `style` attributes, no `class` on tags, no `on*` attributes, no `javascript:` href values, no `<script>`, `<iframe>`, `<frame>`, `<frameset>`, `<object>`, `<embed>`, `<form>`, `<noscript>`.

> **Note:** linkedom is kept for Readability parsing and for server-side link extraction (the full-document pass that populates `ResurrectedPage.outboundLinks`), but NOT as a DOM adapter for `sanitize-html`.

### Link Autopsy Data Flow

```mermaid
flowchart TD
    ResurrectRoute["server-side in /api/resurrect"]
    Parse2["linkedom parse full sanitized archived document"]
    ExcludeNav["remove <nav>,<header>,<footer>,<script> subtrees"]
    ExtractLinks["extract all <a href> with http/https scheme"]
    Dedup["deduplicate by normalized URL"]
    FilterOutbound["filter: eTLD+1 ≠ originalUrl eTLD+1\n(via tldts)"]
    Cap["cap at 60 links"]
    OutboundLinks["ResurrectedPage.outboundLinks[]"]
    Client["client-side batching:\n10 links per batch → POST /api/autopsy"]

    subgraph "Server /api/autopsy (per batch, max 10 URLs)"
        SSRF2["SSRF check each URL"]
        Probe["parallel HEAD probe, max 6 concurrent, 8s timeout"]
        Classify{"classify result"}
        Alive["alive"]
        Unknown["unknown"]
        Dead["dead → CDX lookup"]
        HasArchive{"has snapshot?"}
        DeadArchive["dead-with-archive\n(include archiveUrl)"]
        DeadFinal["dead"]
    end

    ResurrectRoute --> Parse2 --> ExcludeNav --> ExtractLinks --> Dedup --> FilterOutbound --> Cap --> OutboundLinks
    OutboundLinks --> Client
    Client --> SSRF2 --> Probe --> Classify
    Classify -- "200" --> Alive
    Classify -- "401/403/429" --> Unknown
    Classify -- "DNS/4xx/5xx/timeout" --> Dead
    Dead --> HasArchive
    HasArchive -- yes --> DeadArchive
    HasArchive -- no --> DeadFinal
```

### SSRF Protection Model

```mermaid
flowchart TD
    Input["user-submitted URL"]
    SchemeCheck2{"scheme http\nor https?"}
    SchemeError["reject: invalid-scheme"]
    Normalize2["URL_Normalizer"]
    BeforeFetch["before each outbound fetch"]
    Resolve["dns.promises.lookup(hostname)"]
    IPCheck{"IP in blocked\nranges?"}
    BlockedError["reject: ssrf-blocked"]
    FetchOK["HEAD request (redirect: manual)\nIf 405/403/501 or TCP failure → retry GET"]
    RedirectHook["custom redirect handler"]
    HopCount{"hops > 5?"}
    LoopError["classify: dead(redirect-loop)"]
    CheckHopDNS["dns.promises.lookup(redirect hostname)"]
    HopIPCheck{"IP in blocked\nranges?"}
    HopBlocked["reject: ssrf-blocked"]
    FinalURL["use finalUrl for classification"]

    Input --> SchemeCheck2
    SchemeCheck2 -- no --> SchemeError
    SchemeCheck2 -- yes --> Normalize2 --> BeforeFetch
    BeforeFetch --> Resolve --> IPCheck
    IPCheck -- yes --> BlockedError
    IPCheck -- no --> FetchOK --> RedirectHook
    RedirectHook --> HopCount
    HopCount -- yes --> LoopError
    HopCount -- no --> CheckHopDNS --> HopIPCheck
    HopIPCheck -- yes --> HopBlocked
    HopIPCheck -- no --> FinalURL
```

**Blocked IP ranges:**

| Range | Type |
|---|---|
| `127.0.0.0/8`, `::1` | Loopback |
| `10.0.0.0/8` | Private class A |
| `172.16.0.0/12` | Private class B |
| `192.168.0.0/16` | Private class C |
| `169.254.0.0/16`, `fe80::/10` | Link-local |
| `169.254.169.254` | Cloud metadata (AWS IMDSv1) |

### UI State Machine

```mermaid
stateDiagram-v2
    [*] --> Idle : app load
    Idle --> ProvingVitals : user submits URL
    ProvingVitals --> VitalsAlive : status=alive|unknown
    ProvingVitals --> VitalsDead : status=dead|soft-dead
    ProvingVitals --> Error : network failure

    VitalsAlive --> ShowAliveMessage
    ShowAliveMessage --> ConsultingArchives : user clicks "look up archives anyway"

    VitalsDead --> ConsultingArchives : auto-proceed

    ConsultingArchives --> NoSnapshots : CDX returns empty
    ConsultingArchives --> SummoningSpirit : snapshots found
    ConsultingArchives --> Error : CDX unavailable

    SummoningSpirit --> ResurrectedView : content extracted
    SummoningSpirit --> Error : all fallbacks failed

    ResurrectedView --> PerformingAutopsy : auto-start autopsy
    PerformingAutopsy --> AutopsyDone : all batches complete

    Error --> Idle : user retries
    NoSnapshots --> Idle : user retries
```

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: URL normalization is idempotent

*For any* valid URL string `u`, applying the URL_Normalizer twice produces the same result as applying it once: `normalize(normalize(u)).url === normalize(u).url`.

**Validates: Requirements 1.7, 12.1**

### Property 2: Normalized URLs are themselves valid URLs

*For any* valid URL string `u`, the output of `normalize(u)` is a string that the WHATWG `URL` constructor can parse without throwing.

**Validates: Requirements 1.1, 1.3, 1.4, 1.6, 12.2**

### Property 3: Tracking parameters are stripped from all valid URLs

*For any* URL `u` that contains one or more tracking query parameters (utm_source, utm_medium, utm_campaign, utm_content, utm_term, fbclid, gclid), the normalized URL SHALL contain none of those parameters.

**Validates: Requirements 1.2**

### Property 4: `pickSnapshot` returns the newest candidate with sufficient content

*For any* array of snapshots (sorted descending by timestamp) and an injected `getCharCount` function, `pickSnapshot` SHALL return the newest snapshot among the first three for which `getCharCount` returns ≥ 200 characters, or `null` if none of the first three qualifies (triggering raw-body fallback).

**Validates: Requirements 3.2, 3.3, 3.10, 12.3**

### Property 5: Sanitized HTML contains no dangerous elements or attributes

*For any* arbitrary HTML string input (including strings with `<script>`, `on*` handlers, `javascript:` hrefs, `<iframe>`, `<form>`, and `<style>`), the output of the sanitization pipeline SHALL contain none of those elements or attributes.

**Validates: Requirements 7.1, 7.2, 7.3, 7.4**

### Property 6: All `<a>` elements in sanitized output carry noopener/noreferrer/nofollow

*For any* HTML string that produces at least one `<a>` element after sanitization, every `<a>` element in the output SHALL have `rel="noopener noreferrer nofollow"`.

**Validates: Requirements 7.3**

### Property 7: Image sources in resurrected content resolve through Wayback image proxy

*For any* resurrected page whose raw snapshot contains at least one `<img>` element, every `<img src>` in the sanitized output SHALL start with `https://web.archive.org/web/<timestamp>im_/`.

**Validates: Requirements 4.4**

### Property 8: Autopsy never classifies a live 200-responding URL as dead

*For any* set of outbound links where a link returns a live HTTP 200 response (mocked), the Autopsy_Engine SHALL classify that link as `alive` and SHALL NOT classify it as `dead`, `dead-with-archive`, or `unknown`.

**Validates: Requirements 5.7**

---

## Error Handling

### Principle

Every public function in `lib/` and every route handler returns a typed discriminated union instead of throwing. Callers always check the `ok` field before accessing `data`.

```typescript
type ApiResult<T> = { ok: true; data: T } | { ok: false; reason: string };
```

### Error Taxonomy

| Error code | Trigger | User-facing message |
|---|---|---|
| `invalid-scheme` | URL has non-http/https scheme | "Only http and https URLs are supported." |
| `invalid-url` | URL cannot be parsed after normalization | "That doesn't look like a valid URL." |
| `ssrf-blocked` | Hostname resolves to private/loopback/metadata IP | "That URL targets a private or reserved address." |
| `dns` | DNS resolution fails for target | "The domain no longer exists (DNS failure)." |
| `http-404` / `http-410` | 404 or 410 response from live probe | "Page not found (HTTP 404/410)." |
| `http-5xx` | 5xx response from live probe | "Server error (HTTP 5xx)." |
| `timeout` | 8-second probe timeout | "The server didn't respond in time." |
| `soft-dead` | Redirect to different domain's root/search | "Domain was parked or redirected elsewhere." |
| `redirect-loop` | More than 5 redirect hops | "Redirect chain too long (> 5 hops)." |
| `no-snapshots` | CDX returns empty list | "No archived snapshots found for this URL." |
| `cdx-unavailable` | CDX returns 503/504 after one retry | "The spirits are restless — the archive is unavailable. Try again." |
| `fetch-failed` | Snapshot fetch returns HTTP error or times out | "Failed to fetch the archived snapshot." |
| `extract-failed` | Readability fails and raw body is also empty | "Could not extract readable content from this snapshot." |

### Recovery Strategies

| Scenario | Strategy |
|---|---|
| CDX 503/504 | Retry once after 1 s delay (in `lib/wayback.ts`) |
| Snapshot content < 200 chars | Try up to 2 earlier snapshots before falling back to sanitized raw body |
| Autopsy individual link failure | Log error, return `{ url, status: 'unknown' }` — do not fail the entire batch |
| `alive` / `unknown` vitals result | Show informational message; offer "look up archives anyway" button |
| All autopsy CDX lookups fail | Show tombstones with `status: 'dead'` (no archive link); do not block rendering |

### Vercel Edge Cases

All route handlers set `export const maxDuration = 60`. The autopsy endpoint processes batches of up to 10 URLs with server-side concurrency capped at 6, so a single Vercel invocation stays well within the 25-second practical limit for free-tier cold starts.

---

## Testing Strategy

### Framework and Libraries

| Tool | Purpose |
|---|---|
| **Vitest** | Unit and integration test runner |
| **fast-check** | Property-based testing (arbitrary input generation) |
| **linkedom** | DOM environment for server-side rendering tests |
| **vi.mock / vi.fn** | Mock all network calls; no test requires a live internet connection |

### Test File Layout

```
tests/
  url.test.ts          # property + example tests for lib/url.ts
  seance.test.ts        # snapshot selection property + CDX mock tests
  vitals.test.ts        # classifier example tests (mocked network)
  extract.test.ts       # sanitization property + pipeline tests
  autopsy.test.ts       # link classifier mock tests
  wayback.test.ts       # retry + cache unit tests
  resurrect.test.ts     # /api/resurrect fallback + outboundLinks tests
```

### Property-Based Tests

Each property test uses `fc.assert(fc.property(...))` with a minimum run count of 100 iterations. Each is tagged with a comment referencing the design property it validates.

**`tests/url.test.ts` — Property 1: Idempotence**

```typescript
// Feature: necrolink, Property 1: URL normalization is idempotent
it('normalize is idempotent', () => {
  fc.assert(fc.property(
    fc.webUrl({ withQueryParameters: true }),
    (url) => {
      const first = normalizeUrl(url);
      if (!first.ok) return; // skip invalid URLs
      const second = normalizeUrl(first.url);
      expect(second).toEqual(first);
    }
  ), { numRuns: 100 });
});
```

**`tests/url.test.ts` — Property 2: Normalized URLs are valid**

```typescript
// Feature: necrolink, Property 2: Normalized URLs are themselves valid URLs
it('normalized URL is always parseable', () => {
  fc.assert(fc.property(
    fc.webUrl(),
    (url) => {
      const result = normalizeUrl(url);
      if (!result.ok) return;
      expect(() => new URL(result.url)).not.toThrow();
    }
  ), { numRuns: 100 });
});
```

**`tests/url.test.ts` — Property 3: Tracking parameters stripped**

```typescript
// Feature: necrolink, Property 3: Tracking parameters are stripped from all valid URLs
it('tracking params are stripped', () => {
  const trackingKeys = ['utm_source','utm_medium','utm_campaign','fbclid','gclid'];
  fc.assert(fc.property(
    fc.webUrl({ withQueryParameters: false }),
    fc.subarray(trackingKeys, { minLength: 1 }),
    fc.array(fc.string({ minLength: 1 }), { minLength: 1, maxLength: 5 }),
    (baseUrl, keys, values) => {
      const url = new URL(baseUrl);
      keys.forEach((k, i) => url.searchParams.set(k, values[i] ?? 'x'));
      const result = normalizeUrl(url.toString());
      if (!result.ok) return;
      const out = new URL(result.url);
      for (const k of keys) {
        expect(out.searchParams.has(k)).toBe(false);
      }
    }
  ), { numRuns: 100 });
});
```

**`tests/extract.test.ts` — Property 4 (revised): `pickSnapshot` pure function**

```typescript
// Feature: necrolink, Property 4 (revised): pickSnapshot returns the newest candidate with ≥200 chars
import { pickSnapshot } from '../lib/extract';
import fc from 'fast-check';

const tsArb = fc.date({ min: new Date('1996-01-01'), max: new Date('2026-12-01') })
  .map(d => d.toISOString().replace(/[-T:Z.]/g, '').slice(0, 14));

it('pickSnapshot returns newest candidate with charCount >= 200', () => {
  fc.assert(fc.property(
    fc.array(
      fc.record({
        timestamp: tsArb,
        url: fc.webUrl(),
        length: fc.integer({ min: 100, max: 100000 }),
      }),
      { minLength: 1, maxLength: 10 }
    ),
    fc.array(fc.integer({ min: 0, max: 500 }), { minLength: 1, maxLength: 10 }),
    (snapshots, charCounts) => {
      // Sort descending by timestamp (as pickSnapshot expects)
      const sorted = [...snapshots].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      const counts = charCounts.slice(0, sorted.length);

      const getCharCount = (s: Snapshot) => {
        const idx = sorted.indexOf(s);
        return counts[idx] ?? 0;
      };

      const result = pickSnapshot(sorted, getCharCount);
      const eligible = sorted.slice(0, 3).filter((s, i) => (counts[i] ?? 0) >= 200);

      if (eligible.length === 0) {
        expect(result).toBeNull();
      } else {
        // Should pick the first (newest) eligible candidate
        expect(result).toEqual(eligible[0]);
      }
    }
  ), { numRuns: 200 });
});
```

**`tests/extract.test.ts` — Property 5: No dangerous elements after sanitization**

```typescript
// Feature: necrolink, Property 5: Sanitized HTML contains no dangerous elements or attributes
it('sanitizer removes all dangerous content', () => {
  const dangerous = ['<script>alert(1)</script>', '<iframe src="x">', '<img onerror="x">',
    '<a href="javascript:void(0)">x</a>', '<form action="x">', '<style>body{}</style>'];
  fc.assert(fc.property(
    fc.shuffledSubarray(dangerous, { minLength: 1 }),
    fc.string(),
    (injections, filler) => {
      const html = `<div>${filler}${injections.join('')}</div>`;
      const sanitized = sanitizeHtml(html);
      expect(sanitized).not.toMatch(/<script/i);
      expect(sanitized).not.toMatch(/<iframe/i);
      expect(sanitized).not.toMatch(/onerror=/i);
      expect(sanitized).not.toMatch(/javascript:/i);
      expect(sanitized).not.toMatch(/<form/i);
      expect(sanitized).not.toMatch(/<style/i);
    }
  ), { numRuns: 100 });
});
```

**`tests/extract.test.ts` — Property 6: All `<a>` tags have rel**

```typescript
// Feature: necrolink, Property 6: All <a> elements carry noopener/noreferrer/nofollow
it('all anchor tags get correct rel attribute', () => {
  fc.assert(fc.property(
    fc.array(fc.webUrl(), { minLength: 1, maxLength: 20 }),
    (urls) => {
      const html = urls.map(u => `<a href="${u}">link</a>`).join('');
      const sanitized = sanitizeHtml(html);
      const doc = new DOMParser().parseFromString(sanitized, 'text/html');
      doc.querySelectorAll('a').forEach(a => {
        expect(a.getAttribute('rel')).toBe('noopener noreferrer nofollow');
      });
    }
  ), { numRuns: 100 });
});
```

**`tests/extract.test.ts` — Property 7: Image sources use Wayback proxy**

```typescript
// Feature: necrolink, Property 7: Image sources resolve through Wayback image proxy
it('all img src values are rewritten to Wayback proxy', () => {
  fc.assert(fc.property(
    fc.array(fc.webUrl(), { minLength: 1, maxLength: 10 }),
    fc.string({ minLength: 14, maxLength: 14 }),
    (imgUrls, timestamp) => {
      const html = imgUrls.map(u => `<img src="${u}" alt="x">`).join('');
      const rewritten = rewriteLinks(sanitizeHtml(html), timestamp);
      const doc = new DOMParser().parseFromString(rewritten, 'text/html');
      doc.querySelectorAll('img').forEach(img => {
        expect(img.getAttribute('src')).toMatch(
          /^https:\/\/web\.archive\.org\/web\/.*im_\//
        );
      });
    }
  ), { numRuns: 100 });
});
```

**`tests/autopsy.test.ts` — Property 8: 200-responding links are always classified alive**

```typescript
// Feature: necrolink, Property 8: Autopsy never classifies a 200-responding URL as dead
import { vi, it } from 'vitest';
import fc from 'fast-check';
import dns from 'node:dns/promises';

it('200 response always yields alive classification', async () => {
  // Stub DNS to return a public IP (not in any blocked range)
  vi.stubGlobal('fetch', vi.fn());
  vi.spyOn(dns, 'lookup').mockResolvedValue({ address: '93.184.216.34', family: 4 } as any);

  await fc.assert(fc.asyncProperty(
    fc.array(fc.webUrl({ withQueryParameters: false }), { minLength: 1, maxLength: 10 }),
    async (urls) => {
      vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 200 }));
      const results = await checkLinks(urls, 'http://original-domain.com', '20170316101142');
      for (const r of results) {
        expect(r.status).toBe('alive');
      }
    }
  ), { numRuns: 50 });

  vi.restoreAllMocks();
});
```

**`tests/resurrect.test.ts` — /api/resurrect fallback when first snapshot has < 200 chars**

```typescript
// Feature: necrolink — /api/resurrect fallback when first snapshot has < 200 chars
import { vi, it, expect } from 'vitest';

it('resurrect tries up to 2 earlier snapshots when content is under 200 chars', async () => {
  const snapshots: Snapshot[] = [
    { timestamp: '20170316101142', url: 'http://www.dmoz.org/Regional/Asia/Taiwan/', length: 15000 },
    { timestamp: '20170315090000', url: 'http://www.dmoz.org/Regional/Asia/Taiwan/', length: 14000 },
    { timestamp: '20170314080000', url: 'http://www.dmoz.org/Regional/Asia/Taiwan/', length: 13000 },
  ];

  // First snapshot returns tiny content, second returns real content
  let callCount = 0;
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
    callCount++;
    if (callCount === 1) {
      // First snapshot: too small
      return new Response('<html><body><p>x</p></body></html>', { status: 200 });
    }
    // Second snapshot: enough content
    return new Response('<html><body>' + 'word '.repeat(50) + '</body></html>', { status: 200 });
  }));

  // Mock the CDX cache to return our snapshots
  vi.mock('../lib/wayback', () => ({
    getCachedCdx: vi.fn().mockReturnValue(snapshots),
  }));

  const result = await resurrectWithFallback('http://www.dmoz.org/Regional/Asia/Taiwan/', '20170316101142');
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.data.extractedCharCount).toBeGreaterThanOrEqual(200);
    expect(result.data.timestamp).toBe('20170315090000'); // fell back to second snapshot
  }

  vi.restoreAllMocks();
});
```

### Example-Based Tests

**`tests/url.test.ts` — demo-urls.md fixture cases**

```typescript
// Feature: necrolink, Property 2 (example)
const fixtures = [
  { input: 'www.dmoz.org', expected: 'http://www.dmoz.org' },
  { input: 'http://www.wretch.cc/blog/?utm_source=google', expected: 'http://www.wretch.cc/blog/' },
  { input: 'http://xn--fiq228c.example.com/', expected: 'http://xn--fiq228c.example.com' },
];
fixtures.forEach(({ input, expected }) => {
  it(`normalizes ${input}`, () => {
    expect(normalizeUrl(input)).toEqual({ ok: true, url: expected });
  });
});
```

**`tests/vitals.test.ts` — demo-urls.md vitals fixture cases (all network mocked)**

```typescript
// Covers each row in docs/demo-urls.md
const vitalsFixtures = [
  { url: 'http://www.dmoz.org/', mock: 'ENOTFOUND', expected: { status: 'dead', reason: 'dns' } },
  { url: 'http://blog.yam.com/', mock: 404, expected: { status: 'dead', reason: 'http-404' } },
  { url: 'http://www.wretch.cc/blog/', mock: { redirect: 'http://tw.yahoo.com/' }, expected: { status: 'dead', reason: 'soft-dead' } },
  { url: 'http://www.plurk.com/', mock: { redirect: 'https://www.plurk.com/' }, expected: { status: 'alive' } },
  { url: 'http://www.webs-tv.net/', mock: 403, expected: { status: 'unknown' } },
];
```

**`tests/autopsy.test.ts` — covers all four LinkStatus paths (all network mocked)**

Each of the four `LinkStatus` values is covered by an example-based test with mocked fetch and mocked CDX response.

### Test Configuration

```typescript
// vitest.config.ts
export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    coverage: { reporter: ['text', 'lcov'] },
  },
});
```

Run tests with `vitest --run` (single execution, no watch mode).
