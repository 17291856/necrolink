import { classifyVitals } from './vitals';
import { findLatestSnapshot } from './wayback';
import type { AutopsyResult } from './types';

const DEFAULT_CONCURRENCY = 6;
const DEFAULT_PER_LINK_TIMEOUT_MS = 25_000;

export interface CheckLinksOptions {
  concurrency?: number;
  perLinkTimeoutMs?: number;
}

class Semaphore {
  private active = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly max: number) {}

  async acquire(): Promise<void> {
    if (this.active < this.max) {
      this.active++;
      return;
    }
    await new Promise<void>((resolve) => {
      this.queue.push(resolve);
    });
    this.active++;
  }

  release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (next) next();
  }
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  onTimeout: () => T,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(onTimeout()), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function inspectSingleLink(url: string): Promise<AutopsyResult> {
  try {
    const vitals = await classifyVitals(url);
    if (!vitals.ok) {
      return { url, status: 'unknown' };
    }

    if (vitals.data.status === 'alive') {
      return { url, status: 'alive' };
    }

    if (vitals.data.status === 'unknown') {
      return { url, status: 'unknown' };
    }

    // status === 'dead' (includes soft-dead, dns, http-4xx/5xx, timeout, redirect-loop)
    const avail = await findLatestSnapshot(url);
    if (avail.ok && avail.data) {
      return {
        url,
        status: 'dead-with-archive',
        archiveUrl: `https://web.archive.org/web/${avail.data.timestamp}/${url}`,
      };
    }

    return { url, status: 'dead' };
  } catch {
    return { url, status: 'unknown' };
  }
}

/**
 * Check a batch of outbound URLs using classifyVitals + findLatestSnapshot
 * with bounded concurrency (default max 6) and per-link timeout (default 25 s).
 * Never throws; individual errors map to `unknown`.
 */
export async function checkLinks(
  urls: string[],
  _originalUrl?: string,
  _timestamp?: string,
  options: CheckLinksOptions = {},
): Promise<AutopsyResult[]> {
  const concurrency = Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY);
  const perLinkTimeoutMs = Math.max(1, options.perLinkTimeoutMs ?? DEFAULT_PER_LINK_TIMEOUT_MS);
  const semaphore = new Semaphore(concurrency);

  const results = await Promise.all(
    urls.map(async (url): Promise<AutopsyResult> => {
      await semaphore.acquire();
      try {
        return await withTimeout(
          inspectSingleLink(url),
          perLinkTimeoutMs,
          () => ({ url, status: 'unknown' }),
        );
      } catch {
        return { url, status: 'unknown' };
      } finally {
        semaphore.release();
      }
    }),
  );

  return results;
}
