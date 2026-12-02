'use client';

import type { AutopsyResult } from '../lib/types';

interface TombstoneProps {
  result: AutopsyResult;
}

export function Tombstone({ result }: TombstoneProps) {
  if (result.status === 'alive') {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-zinc-900/80 px-3.5 py-2.5 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-400 motion-safe:animate-pulse motion-reduce:animate-none"
          />
          <a
            href={result.url}
            target="_blank"
            rel="noopener noreferrer"
            title={result.url}
            className="truncate text-sm text-zinc-200 hover:text-emerald-300 underline decoration-zinc-600 underline-offset-2"
          >
            {result.url}
          </a>
        </div>
        <span className="shrink-0 rounded-full border border-emerald-500/40 bg-emerald-950/70 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
          Alive
        </span>
      </div>
    );
  }

  if (result.status === 'unknown') {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-700/80 bg-zinc-900/60 px-3.5 py-2.5 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-zinc-600 text-xs font-bold text-zinc-300"
          >
            ?
          </span>
          <span title={result.url} className="truncate text-sm text-zinc-300">
            {result.url}
          </span>
        </div>
        <span className="shrink-0 rounded-full border border-zinc-600 bg-zinc-800 px-2.5 py-0.5 text-xs font-medium text-zinc-300">
          Unknown
        </span>
      </div>
    );
  }

  const hasArchive = result.status === 'dead-with-archive' && Boolean(result.archiveUrl);

  return (
    <article className="flex flex-col justify-between gap-3 rounded-xl border border-zinc-700/90 bg-zinc-900/90 p-3.5 shadow-sm min-w-0">
      <div className="flex items-start gap-2.5 min-w-0">
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="mt-0.5 h-5 w-5 shrink-0 text-amber-300"
        >
          <path
            fill="currentColor"
            d="M12 2a8 8 0 0 0-8 8c0 2.9 1.5 5.4 3.8 6.8V20a1 1 0 0 0 1 1h6.4a1 1 0 0 0 1-1v-3.2A8 8 0 0 0 20 10a8 8 0 0 0-8-8Zm-2.75 9.75a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm5.5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3ZM10.5 19v-2h1v2h-1Zm2 0v-2h1v2h-1Z"
          />
        </svg>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-300">
            {hasArchive ? 'Dead · Archived Copy Found' : 'Dead · No Archive'}
          </p>
          <p title={result.url} className="mt-0.5 truncate text-sm text-zinc-200">
            {result.url}
          </p>
        </div>
      </div>

      {hasArchive ? (
        <a
          href={result.archiveUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-950/70 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-900/60"
        >
          View archived version
        </a>
      ) : (
        <span className="inline-flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-xs font-medium text-zinc-400">
          R.I.P. — Unarchived
        </span>
      )}
    </article>
  );
}
