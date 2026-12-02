'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Candle, type CandleStage } from './Candle';
import { Timeline } from './Timeline';
import { ResurrectedArticle } from './ResurrectedArticle';
import { Tombstone } from './Tombstone';
import type {
  ApiResult,
  AutopsyResult,
  ResurrectedPage,
  SeanceResult,
  Snapshot,
  VitalsResult,
} from '../lib/types';

interface SeanceWorkspaceProps {
  initialUrl?: string;
  hideInput?: boolean;
}

const EXAMPLE_CHIPS = [
  { label: 'DMOZ Taiwan', url: 'http://www.dmoz.org/Regional/Asia/Taiwan/' },
  { label: 'wretch.cc blog', url: 'http://www.wretch.cc/blog/' },
  { label: 'blog.yam.com', url: 'http://blog.yam.com/' },
] as const;

const AUTOPSY_BATCH_SIZE = 10;

const ERROR_MESSAGES: Record<string, string> = {
  'invalid-scheme': 'Only http and https URLs are supported.',
  'invalid-url': "That doesn't look like a valid URL.",
  'ssrf-blocked': 'That URL targets a private or reserved address.',
  dns: 'The domain no longer exists (DNS failure).',
  'http-404': 'Page not found (HTTP 404).',
  'http-410': 'Page permanently removed (HTTP 410).',
  timeout: "The server didn't respond in time.",
  'soft-dead': 'Domain was parked or redirected elsewhere.',
  'redirect-loop': 'Redirect chain too long (> 5 hops).',
  'no-snapshots': 'No archived snapshots found for this URL.',
  'cdx-unavailable': 'The spirits are restless — the archive is unavailable. Try again.',
  'fetch-failed': 'Failed to fetch the archived snapshot.',
  'extract-failed': 'Could not extract readable content from this snapshot.',
};

function describeError(reason: string): string {
  if (ERROR_MESSAGES[reason]) return ERROR_MESSAGES[reason];
  if (reason.startsWith('http-5')) return `Server error (${reason.toUpperCase()}).`;
  return `Summoning interrupted (${reason}).`;
}

export function SeanceWorkspace({ initialUrl = '', hideInput = false }: SeanceWorkspaceProps) {
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [activeUrl, setActiveUrl] = useState(initialUrl);
  const [loadingStage, setLoadingStage] = useState<CandleStage | null>(
    initialUrl ? 'vitals' : null,
  );
  const [loadingLabel, setLoadingLabel] = useState(
    initialUrl ? 'Checking live URL vitals...' : '',
  );
  const [errorReason, setErrorReason] = useState<string | null>(null);
  const [vitals, setVitals] = useState<VitalsResult | null>(null);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [selectedSnapshot, setSelectedSnapshot] = useState<Snapshot | null>(null);
  const [page, setPage] = useState<ResurrectedPage | null>(null);
  const [autopsyResults, setAutopsyResults] = useState<AutopsyResult[]>([]);
  const [autopsyTotal, setAutopsyTotal] = useState(0);

  const runIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const cancelActiveRun = useCallback(() => {
    runIdRef.current += 1;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const runAutopsy = useCallback(
    async (resurrected: ResurrectedPage, runId: number, signal: AbortSignal) => {
      const links = resurrected.outboundLinks;
      setAutopsyResults([]);
      setAutopsyTotal(links.length);

      if (links.length === 0) {
        setLoadingStage(null);
        return;
      }

      for (let i = 0; i < links.length; i += AUTOPSY_BATCH_SIZE) {
        if (runIdRef.current !== runId || signal.aborted) return;

        const batch = links.slice(i, i + AUTOPSY_BATCH_SIZE);
        const checkedSoFar = Math.min(i + batch.length, links.length);
        setLoadingStage('autopsy');
        setLoadingLabel(`Autopsying outbound links (${i + 1}–${checkedSoFar} of ${links.length})...`);

        try {
          const res = await fetch('/api/autopsy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              urls: batch,
              originalUrl: resurrected.originalUrl,
              timestamp: resurrected.timestamp,
            }),
            signal,
          });
          const json = (await res.json()) as ApiResult<AutopsyResult[]>;
          if (runIdRef.current !== runId || signal.aborted) return;

          if (json.ok) {
            setAutopsyResults((prev) => [...prev, ...json.data]);
          } else {
            setAutopsyResults((prev) => [
              ...prev,
              ...batch.map((u) => ({ url: u, status: 'unknown' as const })),
            ]);
          }
        } catch (err) {
          if ((err as { name?: string })?.name === 'AbortError') return;
          if (runIdRef.current !== runId) return;
          setAutopsyResults((prev) => [
            ...prev,
            ...batch.map((u) => ({ url: u, status: 'unknown' as const })),
          ]);
        }
      }

      if (runIdRef.current === runId) {
        setLoadingStage(null);
        setLoadingLabel('');
      }
    },
    [],
  );

  const runResurrect = useCallback(
    async (
      targetUrl: string,
      snapshot: Snapshot,
      allSnapshots: Snapshot[],
      runId: number,
      signal: AbortSignal,
    ) => {
      setSelectedSnapshot(snapshot);
      setPage(null);
      setAutopsyResults([]);
      setAutopsyTotal(0);
      setErrorReason(null);
      setLoadingStage('resurrect');
      setLoadingLabel(`Summoning snapshot ${snapshot.timestamp.slice(0, 8)} from the archive...`);

      try {
        const res = await fetch(
          `/api/resurrect?url=${encodeURIComponent(targetUrl)}&ts=${encodeURIComponent(snapshot.timestamp)}`,
          { signal },
        );
        const json = (await res.json()) as ApiResult<ResurrectedPage>;
        if (runIdRef.current !== runId || signal.aborted) return;

        if (!json.ok) {
          setLoadingStage(null);
          setErrorReason(json.reason);
          return;
        }

        const matchedSnap = allSnapshots.find((s) => s.timestamp === json.data.timestamp);
        if (matchedSnap) {
          setSelectedSnapshot(matchedSnap);
        }
        setPage(json.data);
        await runAutopsy(json.data, runId, signal);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (runIdRef.current !== runId) return;
        setLoadingStage(null);
        setErrorReason('fetch-failed');
      }
    },
    [runAutopsy],
  );

  const runSeance = useCallback(
    async (targetUrl: string, runId: number, signal: AbortSignal) => {
      setErrorReason(null);
      setLoadingStage('seance');
      setLoadingLabel('Consulting Wayback CDX timeline...');

      try {
        const res = await fetch(`/api/seance?url=${encodeURIComponent(targetUrl)}`, { signal });
        const json = (await res.json()) as ApiResult<SeanceResult>;
        if (runIdRef.current !== runId || signal.aborted) return;

        if (!json.ok) {
          setLoadingStage(null);
          setErrorReason(json.reason);
          return;
        }

        setSnapshots(json.data.snapshots);
        setSelectedSnapshot(json.data.selected);
        await runResurrect(targetUrl, json.data.selected, json.data.snapshots, runId, signal);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (runIdRef.current !== runId) return;
        setLoadingStage(null);
        setErrorReason('cdx-unavailable');
      }
    },
    [runResurrect],
  );

  const startPipeline = useCallback(
    async (rawUrl: string) => {
      const trimmed = rawUrl.trim();
      if (!trimmed) {
        setErrorReason('invalid-url');
        return;
      }

      cancelActiveRun();
      const runId = runIdRef.current;
      const controller = new AbortController();
      abortRef.current = controller;

      setActiveUrl(trimmed);
      setErrorReason(null);
      setVitals(null);
      setSnapshots([]);
      setSelectedSnapshot(null);
      setPage(null);
      setAutopsyResults([]);
      setAutopsyTotal(0);
      setLoadingStage('vitals');
      setLoadingLabel('Checking live URL vitals...');

      try {
        const res = await fetch('/api/vitals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: trimmed }),
          signal: controller.signal,
        });
        const json = (await res.json()) as ApiResult<VitalsResult>;
        if (runIdRef.current !== runId || controller.signal.aborted) return;

        if (!json.ok) {
          setLoadingStage(null);
          setErrorReason(json.reason);
          return;
        }

        setVitals(json.data);

        if (json.data.status === 'dead') {
          await runSeance(trimmed, runId, controller.signal);
        } else {
          setLoadingStage(null);
          setLoadingLabel('');
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (runIdRef.current !== runId) return;
        setLoadingStage(null);
        setErrorReason('fetch-failed');
      }
    },
    [cancelActiveRun, runSeance],
  );

  useEffect(() => {
    if (!initialUrl) return;
    const timer = setTimeout(() => {
      void startPipeline(initialUrl);
    }, 0);
    return () => {
      clearTimeout(timer);
      cancelActiveRun();
    };
  }, [initialUrl, startPipeline, cancelActiveRun]);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void startPipeline(urlInput);
  }

  function handleLookUpAnyway() {
    if (!activeUrl) return;
    cancelActiveRun();
    const runId = runIdRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    void runSeance(activeUrl, runId, controller.signal);
  }

  function handleSelectSnapshot(snapshot: Snapshot) {
    if (!activeUrl) return;
    cancelActiveRun();
    const runId = runIdRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    void runResurrect(activeUrl, snapshot, snapshots, runId, controller.signal);
  }

  const deadLinks = autopsyResults.filter(
    (r) => r.status === 'dead' || r.status === 'dead-with-archive',
  );
  const aliveLinks = autopsyResults.filter((r) => r.status === 'alive');
  const unknownLinks = autopsyResults.filter((r) => r.status === 'unknown');

  return (
    <div className="space-y-6 min-w-0">
      {!hideInput && (
        <section
          aria-label="Summon a dead URL"
          className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 shadow-xl shadow-black/40 sm:p-6"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <label htmlFor="necrolink-url" className="block text-sm font-medium text-zinc-200">
              Paste a dead or broken URL to summon its last living snapshot
            </label>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                id="necrolink-url"
                type="text"
                inputMode="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="http://www.dmoz.org/Regional/Asia/Taiwan/"
                className="w-full min-w-0 flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-base text-zinc-100 placeholder:text-zinc-500 accent-green-400"
              />
              <button
                type="submit"
                className="shrink-0 rounded-xl bg-emerald-400 px-6 py-3 text-base font-bold text-zinc-950 hover:bg-emerald-300 transition-colors"
              >
                Summon
              </button>
            </div>
          </form>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-zinc-400">Try a relic:</span>
            {EXAMPLE_CHIPS.map((chip) => (
              <button
                key={chip.url}
                type="button"
                onClick={() => {
                  setUrlInput(chip.url);
                  void startPipeline(chip.url);
                }}
                className="rounded-full border border-zinc-700 bg-zinc-950/80 px-3 py-1 text-xs font-medium text-zinc-200 hover:border-emerald-400/70 hover:text-emerald-300"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Vitals summary banner */}
      {vitals && (
        <section
          aria-label="Vitals verdict"
          className={`rounded-xl border px-4 py-3.5 ${
            vitals.status === 'dead'
              ? 'border-amber-500/40 bg-amber-950/25'
              : 'border-emerald-500/40 bg-emerald-950/25'
          }`}
        >
          {vitals.status === 'dead' ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-amber-200">
                <strong className="font-semibold">Confirmed dead</strong>
                {vitals.reason ? ` (${vitals.reason})` : ''} —{' '}
                {vitals.reason ? describeError(vitals.reason) : 'Proceeding to the archives.'}
              </p>
              <span className="rounded-full border border-amber-400/40 bg-amber-950/60 px-2.5 py-0.5 font-mono text-xs text-amber-200">
                {vitals.reason ?? 'dead'}
              </span>
            </div>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-zinc-200">
                {vitals.status === 'alive'
                  ? 'This URL appears to be alive and reachable.'
                  : 'This URL returned an ambiguous status (401/403/429) — it may block bots.'}
              </p>
              <button
                type="button"
                onClick={handleLookUpAnyway}
                className="shrink-0 rounded-lg border border-emerald-400/60 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
              >
                Look up archives anyway
              </button>
            </div>
          )}
        </section>
      )}

      {/* Active loading candle */}
      {loadingStage && <Candle stage={loadingStage} label={loadingLabel} />}

      {/* Friendly error state */}
      {errorReason && (
        <section
          role="alert"
          className="rounded-xl border border-amber-500/40 bg-zinc-900/90 p-5 text-center space-y-3"
        >
          <p className="text-sm font-semibold text-amber-300">
            {describeError(errorReason)}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => void startPipeline(activeUrl || urlInput)}
              className="rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
            >
              Try again
            </button>
          </div>
        </section>
      )}

      {/* Timeline */}
      {snapshots.length > 0 && (
        <Timeline
          snapshots={snapshots}
          selected={selectedSnapshot}
          onSelect={handleSelectSnapshot}
          disabled={loadingStage === 'resurrect'}
        />
      )}

      {/* Resurrected Article */}
      {page && <ResurrectedArticle page={page} />}

      {/* Link Autopsy Graveyard */}
      {page && (
        <section
          aria-label="Link autopsy"
          className="rounded-xl border border-zinc-800 bg-zinc-900/75 p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-zinc-100">Link Autopsy</h2>
              <p className="text-xs text-zinc-400">
                {autopsyTotal === 0
                  ? 'No outbound external links found in the main document.'
                  : `Inspected ${autopsyResults.length} of ${autopsyTotal} outbound links`}
              </p>
            </div>
            {autopsyResults.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full border border-amber-500/40 bg-amber-950/50 px-2.5 py-0.5 text-amber-200">
                  Dead: {deadLinks.length}
                </span>
                <span className="rounded-full border border-emerald-500/40 bg-emerald-950/50 px-2.5 py-0.5 text-emerald-300">
                  Alive: {aliveLinks.length}
                </span>
                <span className="rounded-full border border-zinc-700 bg-zinc-800 px-2.5 py-0.5 text-zinc-300">
                  Unknown: {unknownLinks.length}
                </span>
              </div>
            )}
          </div>

          {deadLinks.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                Tombstones (Dead Links)
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {deadLinks.map((item) => (
                  <Tombstone key={item.url} result={item} />
                ))}
              </div>
            </div>
          )}

          {aliveLinks.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                Still Breathing (Alive Links)
              </h3>
              <div className="grid grid-cols-1 gap-2">
                {aliveLinks.map((item) => (
                  <Tombstone key={item.url} result={item} />
                ))}
              </div>
            </div>
          )}

          {unknownLinks.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Shrouded (Unknown / Bot-Blocked)
              </h3>
              <div className="grid grid-cols-1 gap-2">
                {unknownLinks.map((item) => (
                  <Tombstone key={item.url} result={item} />
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
