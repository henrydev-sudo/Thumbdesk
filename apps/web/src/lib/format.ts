import type { Benchmark } from '@thumbdesk/shared';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Local time at render; the wire carries ISO 8601 UTC. */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString([], { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

/** 1/10000 units: 4.2× = 42000, CTR 9.8% = 980. */
export function formatMetric(b: Pick<Benchmark, 'metricKind' | 'metricValueBp'>): string {
  return b.metricKind === 'views_multiple' ? `${(b.metricValueBp / 10000).toFixed(1)}× views` : `CTR ${(b.metricValueBp / 100).toFixed(1)}%`;
}

/** 1392651 → "1.39M", 541608 → "542K": compact view counts. */
export function formatCount(n: number): string {
  return new Intl.NumberFormat('en', { notation: 'compact', maximumSignificantDigits: 3 }).format(n);
}

/** Where a benchmark came from, for its caption. */
export function benchmarkSource(b: Pick<Benchmark, 'source' | 'channelTitle' | 'isSimulated'>): string {
  if (b.isSimulated) return 'Simulated sample';
  if (b.source === 'own_channel') return b.channelTitle ? `Your channel · ${b.channelTitle}` : 'Your channel';
  return b.channelTitle ? `TubeIQ · ${b.channelTitle}` : 'TubeIQ';
}

export function formatPercentBp(bp: number): string {
  return `${(bp / 100).toFixed(1)}%`;
}
