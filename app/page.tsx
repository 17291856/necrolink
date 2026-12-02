import { SeanceWorkspace } from '../components/SeanceWorkspace';

export default function Home() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 py-8 sm:px-6 sm:py-12 min-w-0">
      <header className="mb-8 space-y-2 text-center sm:text-left">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-950/50 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-emerald-300">
          Dead-Link Necromancer
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-zinc-50 sm:text-4xl">
          Necrolink
        </h1>
        <p className="max-w-2xl text-sm text-zinc-300 sm:text-base">
          Paste a dead URL. Necrolink summons its last living snapshot from the Internet Archive,
          resurrects a clean modern reading view, and performs an autopsy on every outbound link.
        </p>
      </header>

      <main className="flex-1 min-w-0">
        <SeanceWorkspace />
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
        . No API keys required; all archived HTML is sanitized server-side.
      </footer>
    </div>
  );
}
