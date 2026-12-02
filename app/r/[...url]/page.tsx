import Link from 'next/link';
import { Suspense } from 'react';
import { Candle } from '../../../components/Candle';
import { SeanceWorkspace } from '../../../components/SeanceWorkspace';
import { reconstructPermalinkUrl } from '../../../lib/permalink';

interface PermalinkPageProps {
  params: Promise<{ url: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function PermalinkContent({ params, searchParams }: PermalinkPageProps) {
  const [{ url }, resolvedSearchParams] = await Promise.all([params, searchParams]);
  const targetUrl = reconstructPermalinkUrl(url, resolvedSearchParams);

  return <SeanceWorkspace initialUrl={targetUrl} hideInput />;
}

export default function PermalinkPage({ params, searchParams }: PermalinkPageProps) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 py-8 sm:px-6 sm:py-12 min-w-0">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
            Resurrected Permalink
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-50">Necrolink</h1>
        </div>
        <Link
          href="/"
          className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-emerald-400/60 hover:text-emerald-300"
        >
          ← Summon another URL
        </Link>
      </header>

      <main className="flex-1 min-w-0">
        <Suspense fallback={<Candle stage="vitals" label="Preparing séance..." />}>
          <PermalinkContent params={params} searchParams={searchParams} />
        </Suspense>
      </main>

      <footer className="mt-12 border-t border-zinc-800/80 pt-5 text-center text-xs text-zinc-400 sm:text-left">
        Powered by the{' '}
        <a
          href="https://archive.org/web/"
          target="_blank"
          rel="noopener noreferrer"
          className="text-emerald-400 underline underline-offset-2 hover:text-emerald-300"
        >
          Internet Archive Wayback Machine
        </a>
        .
      </footer>
    </div>
  );
}
