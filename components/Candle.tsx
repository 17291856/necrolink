'use client';

export type CandleStage = 'vitals' | 'seance' | 'resurrect' | 'autopsy';

interface CandleProps {
  stage: CandleStage;
  label: string;
}

const STAGE_BADGES: Record<CandleStage, string> = {
  vitals: 'Step 1 · Vitals Probe',
  seance: 'Step 2 · Séance Timeline',
  resurrect: 'Step 3 · Resurrection',
  autopsy: 'Step 4 · Link Autopsy',
};

export function Candle({ stage, label }: CandleProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-3 rounded-xl border border-emerald-500/30 bg-zinc-900/80 px-4 py-6 text-center shadow-lg shadow-emerald-950/30"
    >
      <div className="relative flex h-16 w-16 items-center justify-center">
        {/* Outer rotating ritual ring */}
        <svg
          viewBox="0 0 64 64"
          aria-hidden="true"
          className="h-16 w-16 text-emerald-400/80 motion-safe:animate-spin motion-reduce:animate-none [animation-duration:6s]"
        >
          <circle
            cx="32"
            cy="32"
            r="28"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="6 5"
          />
          <polygon
            points="32,6 54,46 10,46"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            opacity="0.55"
          />
        </svg>

        {/* Inner static candle flame */}
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="absolute h-7 w-7 text-amber-300 motion-reduce:opacity-90"
        >
          <path
            fill="currentColor"
            d="M12 2c1.9 2.7 3.5 4.9 3.5 7.2A3.5 3.5 0 0 1 12 12.7a3.5 3.5 0 0 1-3.5-3.5C8.5 6.9 10.1 4.7 12 2Z"
          />
          <rect x="9.5" y="13.5" width="5" height="7" rx="1" fill="#e4e4e7" />
        </svg>
      </div>

      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
          {STAGE_BADGES[stage]}
        </p>
        <p className="text-sm text-zinc-200">{label}</p>
      </div>
    </div>
  );
}
