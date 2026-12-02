'use client';

import type { Snapshot } from '../lib/types';

interface TimelineProps {
  snapshots: Snapshot[];
  selected: Snapshot | null;
  onSelect: (snapshot: Snapshot) => void;
  disabled?: boolean;
}

function formatDateShort(ts: string): string {
  return `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;
}

export function Timeline({ snapshots, selected, onSelect, disabled = false }: TimelineProps) {
  if (snapshots.length === 0) return null;

  const byYear = new Map<string, Snapshot[]>();
  for (const snap of snapshots) {
    const year = snap.timestamp.slice(0, 4);
    const group = byYear.get(year);
    if (group) {
      group.push(snap);
    } else {
      byYear.set(year, [snap]);
    }
  }

  const years = Array.from(byYear.keys()).sort((a, b) => b.localeCompare(a));

  return (
    <section
      aria-label="Séance snapshot timeline"
      className="rounded-xl border border-zinc-800 bg-zinc-900/75 p-4 sm:p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-zinc-100">Séance Timeline</h2>
          <p className="text-xs text-zinc-400">
            {snapshots.length} archived HTTP 200 captures · click any dot to summon that snapshot
          </p>
        </div>
        {selected && (
          <span className="rounded-full border border-emerald-500/40 bg-emerald-950/60 px-3 py-1 font-mono text-xs text-emerald-300">
            Selected: {formatDateShort(selected.timestamp)}
          </span>
        )}
      </div>

      <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
        {years.map((year) => {
          const items = byYear.get(year) ?? [];
          return (
            <div key={year} className="flex items-center gap-3 min-w-0">
              <span className="w-12 shrink-0 font-mono text-xs font-semibold text-zinc-300">
                {year}
              </span>
              <div className="flex flex-1 items-center gap-2 overflow-x-auto py-1.5 min-w-0">
                {items.map((snap) => {
                  const isSelected = selected?.timestamp === snap.timestamp;
                  const label = formatDateShort(snap.timestamp);
                  return (
                    <button
                      key={snap.timestamp}
                      type="button"
                      disabled={disabled}
                      onClick={() => onSelect(snap)}
                      aria-pressed={isSelected}
                      aria-label={`Summon snapshot from ${label}`}
                      title={`${label} (${snap.timestamp})`}
                      className={`group relative shrink-0 rounded-full p-1 transition-transform focus-visible:outline-none disabled:opacity-50 ${
                        isSelected ? 'scale-110' : 'hover:scale-110'
                      }`}
                    >
                      <span
                        className={`block h-3 w-3 rounded-full border ${
                          isSelected
                            ? 'border-emerald-200 bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                            : 'border-zinc-500 bg-zinc-700 group-hover:border-emerald-400 group-hover:bg-emerald-500/70'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
