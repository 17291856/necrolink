# Necrolink demo video script (target 2:30, hard limit 3:00)

Format: screen recording of https://necrolink-alpha.vercel.app + voice-over. Dark UI, 1080p, browser zoom 110%.
Record the flow once beforehand so the Wayback responses are warm (archive.org can be slow).
Tone: calm, a little dry. No hype words.

| Time | On screen | Voice-over |
|---|---|---|
| 0:00-0:15 | Black screen, then a browser error page ("This site can't be reached") for dmoz.org. | "Links die. DMOZ, the web directory that organised the early internet, shut down in 2017. Every link to it is a dead end. Necrolink brings those links back." |
| 0:15-0:30 | Open the app. Pause on the title and the input. Click the "DMOZ Taiwan" chip, press Summon. | "Paste a dead URL. Necrolink first checks whether it is really dead: DNS failure, 404, 5xx, or a soft death, where the site redirects you to someone else's homepage." |
| 0:30-0:50 | Vitals verdict "Confirmed dead (dns)". Timeline appears. Scroll slowly down the years. | "It is dead, so we hold a séance. The timeline shows 246 captures from the Wayback Machine, one dot per day, grouped by year." |
| 0:50-1:15 | Click the 2007-01-10 dot. Candle spinner, then the resurrected article appears. Hover the "Last seen alive: Jan 10, 2007" bar. | "Let's go back to 2007. Necrolink fetches the raw snapshot, decodes the old encodings, extracts the readable content, sanitizes it, and rewrites links so nothing leaks to the archive's scripts. A clean page, last seen alive on January 10, 2007." |
| 1:15-1:50 | Autopsy section fills in: tombstones appear. Zoom on "Dead: 7, Alive: 1". Point at AltaVista, Ask, Gigablast. | "Then the autopsy. Every outbound link is probed. Seven of the first ten are dead. These were the search engines DMOZ recommended in 2007: AltaVista, Ask, Gigablast. Where an archived copy exists, the tombstone offers it." |
| 1:50-2:00 | Click "View archived version" on Lycos or Gigablast. Show the archive page for 3 seconds, back. | "One click, and even a dead link has a last known body." |
| 2:00-2:15 | Click Download Markdown (show file with YAML header), then Copy Citation URL ("Copied!"). | "Export it as Markdown with the original URL and the date it was last alive, or copy a stable citation link." |
| 2:15-2:45 | Split screen: `.kiro/steering`, `.kiro/specs/necrolink/tasks.md`, then `docs/kiro-journey.md`. | "Built for Kiroween with Kiro's spec workflow: steering files, then requirements, design and twelve tasks. Kiro built the first five tasks, including the URL normaliser and SSRF guard, and I reviewed every output and wrote down every defect. When my free credits ran out, I finished tasks six to twelve by hand, strictly from the same spec. The journey log is in the repo." |
| 2:45-2:55 | End card: logo, URL, repo, "Powered by the Internet Archive". | "Necrolink. Because the web should have a memory, and a dead link should have a grave." |

## Recording checklist
- [ ] Warm up: run the DMOZ 2007 flow once, then record (archive.org is sometimes slow).
- [ ] Hide bookmarks bar and personal tabs; use a clean browser profile.
- [ ] Do not show the Vercel dashboard, emails or account pages.
- [ ] 1920x1080, system audio off, voice recorded in a quiet room.
- [ ] Final length under 3:00 (judges may stop watching at 3:00).
- [ ] Upload to YouTube as public or unlisted, and test the link logged out.

## If a take goes wrong
- If archive.org is slow at 0:50, cut the wait in editing (the Candle spinner is fine for 2 seconds).
- Fallback hero: `http://www.dmoz.org/Arts/Animation/` (latest snapshot, 3 alive / 5 dead-with-archive / 2 unknown).

## Facts to double-check before saying them
- "246 captures" for the DMOZ Taiwan URL (it can change with new archive crawls; re-read the timeline header before recording).
- "Seven of the first ten are dead": re-read the Link Autopsy summary on screen and say what it shows.
