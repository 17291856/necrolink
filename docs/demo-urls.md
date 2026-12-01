# Demo & test URLs

Probed on 2026-12-01 (Taiwan). Use these as fixtures for the vitals classifier and as the demo-video script.

## Hero demo (use this in the video)

**`http://www.dmoz.org/Regional/Asia/Taiwan/`**
- Domain is gone (DNS `ENOTFOUND`). DMOZ shut down in 2017.
- Snapshots from 1999 to 2025; last good page `20170316101142`.
- Real content (~15k chars of listing text) and 15 outbound links to 2017-era Taiwanese sites, which makes a perfect **link autopsy** demo.

Backup hero: `http://www.dmoz.org/Arts/Animation/` (last good `20170313135816`, 20 outbound links).

## Vitals classifier fixtures

| URL | Live behaviour | Expected verdict | Archive |
|---|---|---|---|
| `http://www.dmoz.org/` | DNS ENOTFOUND | dead (dns) | 1999–2025 |
| `http://www.xuite.net/` | DNS ENOTFOUND | dead (dns) | 2005–2023 |
| `http://blog.xuite.net/` | DNS ENOTFOUND | dead (dns) | 2005–2020 |
| `http://blog.yam.com/` | 404 | dead (http) | 2005–2017, last `20170514155807` |
| `http://www.wretch.cc/blog/` | 301 → `http://tw.yahoo.com/` | **soft-dead** (redirect to another site's homepage) | 2004–2013, last `20131210231814` |
| `http://www.geocities.com/SiliconValley/` | 301 → `https://www.yahoo.com/` | **soft-dead** | 1996–1999 |
| `http://www.kimo.com.tw/` | 301 → `http://tw.yahoo.com/` | **soft-dead** | 1998–2008 |
| `http://www.altavista.com/` | 301 → `https://search.yahoo.com/?fr=altavista` | **soft-dead** | 1996–2026 |
| `http://www.plurk.com/` | 301 → `https://www.plurk.com/` (same host, https) | alive | — |
| `http://www.webs-tv.net/` | 403 (bot block) | unknown, not dead | 2000–2026 |
| `http://www.google.com/reader/` | 301 → `/reader/about/` (same domain, different path) | alive (moved); use "look up archives anyway" → **no snapshots** → test the "nothing to summon" empty state | none |

## Spec implications

- **Soft death must count as dead.** A redirect to a *different registrable domain* whose path is `/` (or a search page) means the original content is gone. A same-domain http→https or `www` redirect is alive.
- **403/429 are "unknown", not dead.** Many live sites block bots.
- **archive.org is flaky.** During probing, wildcard CDX queries returned 503/504 and timed out. Expect it: retry once with backoff, keep timeouts, and show a friendly "the spirits are restless, try again" state.
- Some early snapshots are tiny redirect stubs (e.g. `blog.xuite.net/242277` @2005 is 24 bytes). Snapshot selection should skip responses with almost no content and fall back to the previous good one.
