# I built a dead-link necromancer with Kiro, and the hard part was reviewing it

*Draft for dev.to / Medium. Tags: kiro, nextjs, webdev, hackathon. Begin the post body with #KiroweenHackathon26 where the platform allows.*

#KiroweenHackathon26

DMOZ shut down in 2017. It was the directory that organised the early web, and every link that pointed to it is now an error page. The Internet Archive remembers it, but getting from a 404 to a readable page is slow, and nobody tells you which of the *other* links on that page are dead too.

So for Kiroween I built **Necrolink**: paste a dead URL, and it summons the page from the Wayback Machine, shows it as a clean reading view, and performs an autopsy on every outbound link. Live demo: https://necrolink-alpha.vercel.app. Code (MIT): https://github.com/17291856/necrolink.

## The demo that sold me
DMOZ Taiwan, as it looked on 10 January 2007. It recommended search engines: AltaVista, Ask, Gigablast, Lycos, MSN. Of the first ten outbound links, seven are dead today. Two have an archived copy, one click away from a tombstone.

## What a dead link actually is
"Dead" is not just a 404. Necrolink distinguishes:
- DNS failure (the domain is gone)
- 404, 410, 5xx
- timeouts and redirect loops
- **soft death**: wretch.cc does not 404, it redirects to a Yahoo homepage. A status-code check calls it alive.
- **unknown**: 403 and 429 mean "bot blocked", not dead

I probed real sites before writing the spec, so these rules went into the steering files first.

## How Kiro fit in
I used Kiro's steering and spec workflow: requirements in EARS, a design with correctness properties, a 12-task plan. Kiro built the first five tasks. My job was to review each one against hostile input and real archived pages, then send the findings back.

Reviewing found things the tests did not:
- `ftp://example.com` was accepted and turned into `http://ftp//example.com`. The property tests only generated http URLs, so they never reached that branch.
- The SSRF guard missed IPv4-mapped IPv6 addresses like `::ffff:127.0.0.1`.
- Old Taiwanese pages in Big5 turned into mojibake, because the code decoded everything as UTF-8.
- A real page with a `<meta refresh>` before `<!DOCTYPE>` crashed the HTML parser, and no synthetic test would have produced that shape.
- The Wayback CDX parameter `limit=300` returns the *oldest* 300 captures. It needs `limit=-300`. Mocks cannot find that.

Two lessons I will keep: a property test is only as strong as its generator, and a mock that does not match the real error shape tests nothing. Two of Kiro's tests passed against broken code for exactly those reasons.

## An honest note
My free Kiro credits ran out during task 5, and the hackathon credits did not arrive in time. I finished tasks 6 to 12 by hand, strictly following the Kiro-generated spec and task list. The whole log, including every defect, is in `docs/kiro-journey.md`. I did not use hooks or MCP.

## What is next
A browser extension that resurrects a link on a 404 page, whole-site link audits, a Chinese UI, and other archives besides the Wayback Machine.

Built with Next.js 16, TypeScript, Tailwind, Vitest and fast-check, Readability, linkedom, sanitize-html. Thanks to the Internet Archive, which does the actual resurrecting.
