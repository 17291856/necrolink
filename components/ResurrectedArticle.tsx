'use client';

import { useEffect, useRef, useState } from 'react';
import TurndownService from 'turndown';
import type { ResurrectedPage } from '../lib/types';

interface ResurrectedArticleProps {
  page: ResurrectedPage;
}

function formatLastSeen(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function slugifyFilename(title: string): string {
  const clean = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || 'necrolink-resurrected';
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function ResurrectedArticle({ page }: ResurrectedArticleProps) {
  const [copiedCitation, setCopiedCitation] = useState(false);
  const [copiedPermalink, setCopiedPermalink] = useState(false);
  const citationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const permalinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (citationTimerRef.current) clearTimeout(citationTimerRef.current);
      if (permalinkTimerRef.current) clearTimeout(permalinkTimerRef.current);
    };
  }, []);

  function handleDownloadMarkdown() {
    const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
    const markdownBody = turndown.turndown(page.content);
    const frontmatter = [
      '---',
      `title: ${JSON.stringify(page.title)}`,
      `originalUrl: ${JSON.stringify(page.originalUrl)}`,
      `lastSeenAlive: ${JSON.stringify(page.snapshotDate)}`,
      `archiveUrl: ${JSON.stringify(page.archiveUrl)}`,
      '---',
      '',
    ].join('\n');

    const blob = new Blob([`${frontmatter}${markdownBody}\n`], {
      type: 'text/markdown;charset=utf-8',
    });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = `${slugifyFilename(page.title)}-${page.timestamp.slice(0, 8)}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(blobUrl);
  }

  async function handleCopyCitation() {
    const ok = await copyText(page.archiveUrl);
    if (!ok) return;
    setCopiedCitation(true);
    if (citationTimerRef.current) clearTimeout(citationTimerRef.current);
    citationTimerRef.current = setTimeout(() => setCopiedCitation(false), 2000);
  }

  async function handleCopyPermalink() {
    const permalink = `${window.location.origin}/r/${encodeURIComponent(page.originalUrl)}`;
    const ok = await copyText(permalink);
    if (!ok) return;
    setCopiedPermalink(true);
    if (permalinkTimerRef.current) clearTimeout(permalinkTimerRef.current);
    permalinkTimerRef.current = setTimeout(() => setCopiedPermalink(false), 2000);
  }

  return (
    <section
      aria-label="Resurrected page"
      className="rounded-xl border border-zinc-800 bg-zinc-900/75 overflow-hidden"
    >
      {/* "Last seen alive" header bar */}
      <header className="border-b border-zinc-800 bg-zinc-950/70 px-4 py-4 sm:px-6">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full border border-emerald-500/40 bg-emerald-950/70 px-2.5 py-0.5 font-semibold text-emerald-300">
              Last seen alive: {formatLastSeen(page.snapshotDate)}
            </span>
            <span className="font-mono text-zinc-400">
              {page.extractedCharCount.toLocaleString()} chars
            </span>
          </div>

          <h2 className="text-xl font-bold text-zinc-50 sm:text-2xl break-words">
            {page.title}
          </h2>

          <p className="text-xs text-zinc-400 break-all">
            Original URL: <span className="font-mono text-zinc-200">{page.originalUrl}</span>
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
            >
              Download Markdown
            </button>
            <button
              type="button"
              onClick={handleCopyCitation}
              className="rounded-lg border border-zinc-700 bg-zinc-800/90 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-emerald-500/50 hover:text-emerald-300"
            >
              {copiedCitation ? 'Copied!' : 'Copy Citation URL'}
            </button>
            <button
              type="button"
              onClick={handleCopyPermalink}
              className="rounded-lg border border-zinc-700 bg-zinc-800/90 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-emerald-500/50 hover:text-emerald-300"
            >
              {copiedPermalink ? 'Copied!' : 'Copy Permalink'}
            </button>
            <a
              href={page.archiveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-amber-400/50 hover:text-amber-300"
            >
              View original snapshot ↗
            </a>
          </div>
        </div>
      </header>

      {/* Sanitized HTML reading body */}
      <div className="px-4 py-6 sm:px-6">
        <div
          className="necrolink-prose mx-auto max-w-prose"
          dangerouslySetInnerHTML={{ __html: page.content }}
        />
      </div>
    </section>
  );
}
