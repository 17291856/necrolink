export type ApiResult<T> = { ok: true; data: T } | { ok: false; reason: string };

export type VitalsStatus = 'alive' | 'dead' | 'unknown';

export type DeadReason =
  | 'dns'
  | `http-${number}`
  | 'timeout'
  | 'soft-dead'
  | 'redirect-loop'
  | 'ssrf-blocked';

export interface VitalsResult {
  status: VitalsStatus;
  reason?: DeadReason;
  finalUrl?: string;
}

export interface Snapshot {
  timestamp: string; // 'YYYYMMDDHHmmss'
  url: string;
  length: number;
}

export interface SeanceResult {
  snapshots: Snapshot[];
  selected: Snapshot;
}

export interface ResurrectedPage {
  title: string;
  content: string;
  snapshotDate: string;
  originalUrl: string;
  archiveUrl: string;
  timestamp: string;
  extractedCharCount: number;
  outboundLinks: string[];
}

export type LinkStatus = 'alive' | 'dead' | 'dead-with-archive' | 'unknown';

export interface AutopsyResult {
  url: string;
  status: LinkStatus;
  archiveUrl?: string;
}

export type NormalizeResult = { ok: true; url: string } | { ok: false; reason: string };
