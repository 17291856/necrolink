import sanitizeHtml from 'sanitize-html';
import { DOMParser } from 'linkedom';
import { Readability } from '@mozilla/readability';
import { getDomain } from 'tldts';
import { normalizeUrl } from './url.js';
import type { Snapshot } from './types.js';

// ─────────────────────────────────────────────────────────────
// sanitize-html configuration
// ─────────────────────────────────────────────────────────────

export const SANITIZE_CONFIG: sanitizeHtml.IOptions = {
  allowedTags: [
    'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'a', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
    'strong', 'em', 'b', 'i', 'u', 's',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
    'img', 'figure', 'figcaption', 'dl', 'dt', 'dd',
    'hr', 'br', 'span', 'div', 'section', 'article',
  ],
  allowedAttributes: {
    'a':   ['href', 'title', 'rel'],
    'img': ['src', 'alt', 'title', 'width', 'height'],
    'td':  ['colspan', 'rowspan'],
    'th':  ['colspan', 'rowspan'],
  },
  allowedSchemes: ['http', 'https'],
  transformTags: {
    'a': (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, rel: 'noopener noreferrer nofollow' },
    }),
  },
  // <style>, <link>, <meta>, <base> are not in allowedTags — stripped automatically.
  // style= is not in allowedAttributes — stripped automatically.
};

// ─────────────────────────────────────────────────────────────
// sanitizeContent
// ─────────────────────────────────────────────────────────────

export function sanitizeContent(html: string): string {
  return sanitizeHtml(html, SANITIZE_CONFIG);
}

// ─────────────────────────────────────────────────────────────
// visibleTextLength
// ─────────────────────────────────────────────────────────────

/**
 * Returns the visible text length of an HTML string — strips markup and
 * collapses whitespace, then measures the result.
 */
export function visibleTextLength(html: string): number {
  // parseFragment: a bare parse throws in linkedom's `body` getter for some real
  // pages (e.g. blog.yam.com 2017 starts with <meta refresh> before <!DOCTYPE>).
  const doc = parseFragment(html);
  const textContent = doc.body?.textContent || '';
  const text = textContent.replace(/\s+/g, ' ').trim();
  return text.length;
}

// ─────────────────────────────────────────────────────────────
// rewriteLinks
// ─────────────────────────────────────────────────────────────

/**
 * Parse an HTML fragment safely by wrapping it in a full document shell.
 * This prevents linkedom from returning a null documentElement for bare fragments.
 */
function parseFragment(html: string) {
  return new DOMParser().parseFromString(
    `<!doctype html><html><head></head><body>${html}</body></html>`,
    'text/html',
  );
}

/**
 * Rewrite <img src> to Wayback image proxy format and same-site <a href>
 * to archived Wayback URLs.
 */
export function rewriteLinks(
  html: string,
  timestamp: string,
  originalUrl: string,
): string {
  const doc = parseFragment(html);

  const originalDomain = getDomain(originalUrl);

  // Rewrite all <img src>
  const imgs = doc.querySelectorAll('img[src]');
  for (const img of imgs) {
    const src = img.getAttribute('src');
    if (!src) continue;

    // Skip already-rewritten Wayback URLs
    if (src.includes('web.archive.org/web/')) continue;

    let absoluteSrc = src;
    if (!/^https?:\/\//i.test(src)) {
      // Relative URL — resolve against originalUrl
      try {
        absoluteSrc = new URL(src, originalUrl).toString();
      } catch {
        absoluteSrc = src;
      }
    }

    img.setAttribute(
      'src',
      `https://web.archive.org/web/${timestamp}im_/${absoluteSrc}`,
    );
  }

  // Rewrite same-site <a href>
  const anchors = doc.querySelectorAll('a[href]');
  for (const anchor of anchors) {
    const href = anchor.getAttribute('href');
    if (!href) continue;

    // Skip already-rewritten Wayback URLs
    if (href.includes('web.archive.org/web/')) continue;

    let resolvedHref: string;
    try {
      resolvedHref = new URL(href, originalUrl).href;
    } catch {
      continue; // unparseable — skip
    }

    // Skip non-http(s) after resolution (e.g. mailto:)
    if (!/^https?:\/\//i.test(resolvedHref)) continue;

    const hrefDomain = getDomain(resolvedHref);
    if (originalDomain && hrefDomain && hrefDomain === originalDomain) {
      anchor.setAttribute('href', `https://web.archive.org/web/${timestamp}/${resolvedHref}`);
    }
    // else: outbound or un-rewriteable — leave unchanged
  }

  return doc.body.innerHTML;
}

// ─────────────────────────────────────────────────────────────
// extractOutboundLinks
// ─────────────────────────────────────────────────────────────

/**
 * Extract up to 60 unique outbound links from raw archived HTML.
 * Removes nav/header/footer/script subtrees before extraction.
 */
export function extractOutboundLinks(
  rawHtml: string,
  originalUrl: string,
): string[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  // Remove excluded subtrees
  for (const selector of ['nav', 'header', 'footer', 'script']) {
    const elements = doc.querySelectorAll(selector);
    for (const el of elements) {
      el.parentNode?.removeChild(el);
    }
  }

  const originalDomain = getDomain(originalUrl);
  const seen = new Set<string>();
  const results: string[] = [];

  const anchors = doc.querySelectorAll('a[href]');
  for (const anchor of anchors) {
    if (results.length >= 60) break;

    const href = anchor.getAttribute('href');
    if (!href) continue;
    if (!/^https?:\/\//i.test(href)) continue;

    // Normalize for deduplication
    const normalized = normalizeUrl(href);
    if (!normalized.ok) continue;
    const normUrl = normalized.url;

    if (seen.has(normUrl)) continue;
    seen.add(normUrl);

    // Filter: only outbound (eTLD+1 differs from originalUrl)
    const hrefDomain = getDomain(normUrl);
    if (!hrefDomain || hrefDomain === originalDomain) continue;

    results.push(normUrl);
  }

  return results;
}

// ─────────────────────────────────────────────────────────────
// extractContent
// ─────────────────────────────────────────────────────────────

/**
 * Full extraction pipeline:
 * 1. Run Readability on a fresh DOM parse
 * 2. Fall back to raw body if Readability yields < 200 chars
 * 3. Sanitize and rewrite links
 * 4. Extract outbound links from raw HTML on a separate parse
 */
export function extractContent(
  rawHtml: string,
  timestamp: string,
  originalUrl: string,
): { content: string; title: string; charCount: number; outboundLinks: string[] } {
  const parser = new DOMParser();

  // Drop junk before <!DOCTYPE>/<html>. Real case: blog.yam.com 2017 starts with a
  // <meta refresh> line, which linkedom turns into the root element (empty <body>).
  const docStart = rawHtml.search(/<!doctype|<html[\s>]/i);
  const html = docStart > 0 ? rawHtml.slice(docStart) : rawHtml;

  // Parse #1 — Readability (MUTATES the doc it receives)
  const doc1 = parser.parseFromString(html, 'text/html');
  // Readability expects a window-like object; linkedom's document works here
  const article = new Readability(doc1 as unknown as Document).parse();

  let htmlContent: string;
  let title: string;

  if (article && article.content && visibleTextLength(article.content) >= 200) {
    htmlContent = article.content;
    title = (article.title ?? '').trim();
  } else {
    // Parse #2 — raw body fallback
    const doc2 = parser.parseFromString(html, 'text/html');
    htmlContent = doc2.body?.innerHTML ?? html;
    title = '';
  }

  // Title fallback: use <title> element when Readability returns no title
  if (!title) {
    const docForTitle = new DOMParser().parseFromString(html, 'text/html');
    title = (docForTitle.querySelector('title')?.textContent ?? '').trim();
  }

  // Rewrite links first (before sanitization)
  const rewritten = rewriteLinks(htmlContent, timestamp, originalUrl);
  // Sanitize last — final pass, nothing dangerous reaches the client
  const content = sanitizeContent(rewritten);

  // charCount: visible text length (strips markup and collapses whitespace)
  const charCount = visibleTextLength(content);

  // Parse #3 — outbound links from raw HTML (separate from Readability parse)
  const outboundLinks = extractOutboundLinks(html, originalUrl);

  return { content, title, charCount, outboundLinks };
}

// ─────────────────────────────────────────────────────────────
// pickSnapshot
// ─────────────────────────────────────────────────────────────

/**
 * From a list of snapshots (sorted descending by timestamp),
 * return the first one (among the first 3) where getCharCount returns >= 200.
 * Returns null if none of the first 3 qualifies.
 */
export function pickSnapshot(
  snapshots: Snapshot[],
  getCharCount: (s: Snapshot) => number,
): Snapshot | null {
  const limit = Math.min(3, snapshots.length);
  for (let i = 0; i < limit; i++) {
    if (getCharCount(snapshots[i]) >= 200) {
      return snapshots[i];
    }
  }
  return null;
}
