---
inclusion: always
---

# Product: Necrolink — the dead-link necromancer

## One-liner
Paste a dead URL. Necrolink summons its last living snapshot from the Internet Archive, resurrects it as a clean, modern, readable page, and performs an autopsy on every outbound link it contained.

## Problem
Link rot is everywhere: a large share of links cited in articles, papers, wikis and docs no longer work. When a link dies, people hit a 404, give up, and lose the knowledge behind it. The Wayback Machine often has a copy, but finding the right snapshot and reading a 1999-era page with broken images, frames and dead links inside it is painful.

## Audience
- Students and researchers following citations in papers and theses
- Wikipedia / docs editors fixing broken references
- Developers following old Stack Overflow / blog links
- Anyone nostalgic for a vanished website

## Hackathon context
- Kiroween 2026, category: **Resurrection** (bring dead technology / dead web back to life with today's tech)
- Also targeting: Best Student Project, Best Demo
- Judging: Potential Impact, Kiro usage, Design, Innovation, Presentation (equal weight)
- Deadline: Dec 4, 2026 2:00 pm PT. Scope must fit ~3 days.

## Core user flow (the "séance")
1. **Summon** — user pastes a URL. We check if it's actually dead (HTTP error, DNS failure, parked domain).
2. **Séance timeline** — list archived snapshots (Wayback CDX API) on a timeline; default to the last good HTTP 200 snapshot before death.
3. **Resurrection** — fetch the raw snapshot, extract the main content, rewrite images/links to archived copies, render it as a modern readable page with a "died on / last seen alive" header.
4. **Link autopsy** — check every outbound link in the resurrected page: alive, dead (with archived replacement if one exists), or unknown. Show dead ones as a graveyard of tombstones.
5. **Take it with you** — export as Markdown/HTML, copy a citation-ready archive link, share a permalink.

## Design direction (Costume-level polish)
- Dark ritual theme: candlelight glow, ectoplasm green accents, subtle fog. Spooky but readable — content pages must stay highly legible.
- Tombstones for dead links, "heartbeat" indicator for live ones.
- Motion is purposeful (the summoning animation hides real network latency), and respects `prefers-reduced-motion`.
- Must work on mobile.

## Non-goals
- No user accounts, no database required for MVP.
- Do not proxy or re-host copyrighted content beyond rendering it for the requesting user with clear attribution to the Internet Archive.
