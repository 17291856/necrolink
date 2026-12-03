# Demo & test URLs

Probed on 2026-12-01 (Taiwan). Use these as fixtures for the vitals classifier and as the demo-video script.

## Hero demo (use this in the video)

**`http://www.dmoz.org/Regional/Asia/Taiwan/`**
- Domain is gone (DNS `ENOTFOUND`). DMOZ shut down in 2017.
- Snapshots from 1999 to 2025; last good page `20170316101142`.
- Real content (~15k chars of listing text) and 15 outbound links to 2017-era Taiwanese sites, which makes a perfect **link autopsy** demo.
- **Correction (Dec 2, task 4 review):** run through the real extractor, this page has **no listed sites**. It is a category hub (subcategory links only, all dmoz.org). Its 11 outbound links are DMOZ's "search this on other engines" box (AOL, Ask, Bing, DuckDuckGo, Gigablast, Google, Ixquick, Yahoo, Yandex, Yippy) + Twitter. Still a usable story ("even the search engines it recommended are dying": Gigablast, Ixquick→Startpage, Yippy), but decide after task 8 using measured dead rates.
- Candidates with real site listings (2017 snapshots): `Regional/Asia/Taiwan/News_and_Media/` (6 listings: cna.com.tw, etaiwannews, taiwansnews.net, BBC 2000 article, topix), `Regional/Asia/Taiwan/Travel_and_Tourism/` (4: taiwanho.com, sinica.edu.tw/tit, taiwan.net.tw, dennisflood.com), `Arts/Animation/` (5).
- Older snapshot `Regional/Asia/Taiwan/` @ `20070110032113`: 18 outbound, search box points to AltaVista, a9.com, Clusty, Lycos, mostly dead now. Strong autopsy candidate.
- `blog.yam.com` @ `20170514155807` starts with `<meta http-equiv="refresh" content="0;url=http://tian.yam.com">` before `<!DOCTYPE>`: the last capture is a redirect page to yam's 天空部落 portal. Good real-world fixture for parser robustness.
- `tw.dir.yahoo.com` (Yahoo!奇摩分類) is soft-dead (301 → tw.yahoo.com) but its category-page URLs weren't found in the archive; skip.

Backup hero: `http://www.dmoz.org/Arts/Animation/` (last good `20170313135816`, 20 outbound links).

## Hero decision (Dec 3, measured through the real UI + API)

**Hero: `http://www.dmoz.org/Regional/Asia/Taiwan/`, then click the 2007-01-10 snapshot (`20070110032113`) on the timeline.**
Autopsy of the first 10 outbound links: **7 dead** (5 unarchived, 2 with an archive copy), 1 alive (Google), 2 unknown (a9, Clusty). Story: "the search engines DMOZ recommended in 2007 are mostly gone".
Verdicts spot-checked against curl: AOL legacy path 404, Ask/Gigablast DNS gone, MSN/AltaVista redirect to another engine's search page (soft-dead), Wisenut 404.

Other candidates measured (first 10 links, 2017 snapshots): News_and_Media 4 alive / 5 dead / 1 unknown; Travel_and_Tourism 5 alive / 5 dead; Arts/Animation 3 alive / 5 dead-with-archive / 2 unknown. The 2007 page has the highest dead rate and the best "time travel" moment.

Video flow: type DMOZ Taiwan, Summon, "Confirmed dead (dns)", timeline, click 2007, resurrected article, tombstones, "View archived version", Download Markdown.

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
| `http://www.google.com/reader/` | 301 → `https://www.google.com/reader/about/` → **404** (re-checked Dec 2; `/reader/about/` is gone too) | dead (http-404) | check |

## Spec implications

- **Soft death must count as dead.** A redirect to a *different registrable domain* whose path is `/` (or a search page) means the original content is gone. A same-domain http→https or `www` redirect is alive.
- **403/429 are "unknown", not dead.** Many live sites block bots.
- **archive.org is flaky.** During probing, wildcard CDX queries returned 503/504 and timed out. Expect it: retry once with backoff, keep timeouts, and show a friendly "the spirits are restless, try again" state.
- Some early snapshots are tiny redirect stubs (e.g. `blog.xuite.net/242277` @2005 is 24 bytes). Snapshot selection should skip responses with almost no content and fall back to the previous good one.
