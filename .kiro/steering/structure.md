---
inclusion: always
---

# Project structure

```
app/
  page.tsx                 # Summon screen (URL input)
  r/[...url]/page.tsx      # Resurrected page view (shareable permalink)
  api/
    vitals/route.ts        # Is the URL dead? (status, DNS, parked-domain heuristics)
    seance/route.ts        # Snapshot timeline from the CDX API
    resurrect/route.ts     # Fetch snapshot, extract, sanitize, rewrite links
    autopsy/route.ts       # Check outbound links, find archived replacements
lib/
  url.ts                   # Normalization helpers (pure, property-tested)
  wayback.ts               # archive.org client (timeouts, cache, UA)
  extract.ts               # Readability extraction + sanitizing
  autopsy.ts               # Link classifier
components/                # UI pieces: Candle, Tombstone, Timeline, ResurrectedArticle
tests/                     # Vitest + fast-check
```

- Keep `lib/` free of React and Next.js imports so it can be unit-tested directly.
- One component per file, named exports.
- Do NOT add `.kiro/` to `.gitignore`; it must ship in the public repo.
