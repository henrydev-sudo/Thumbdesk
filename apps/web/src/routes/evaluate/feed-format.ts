/** View counts and ages written the way YouTube writes them under a thumbnail. */
export function compactViews(n: number): string {
  if (n < 1000) return `${n} views`;
  if (n < 1_000_000) return `${n < 10_000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') : Math.floor(n / 1000)}K views`;
  return `${n < 10_000_000 ? (n / 1_000_000).toFixed(1).replace(/\.0$/, '') : Math.floor(n / 1_000_000)}M views`;
}

export function timeAgo(iso: string, now = Date.now()): string {
  const days = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 86_400_000));
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'} ago`;
  if (days < 1) return 'today';
  if (days < 7) return unit(days, 'day');
  if (days < 30) return unit(Math.floor(days / 7), 'week');
  if (days < 365) return unit(Math.floor(days / 30), 'month');
  return unit(Math.floor(days / 365), 'year');
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : Math.round(((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2);
}

/**
 * The line under your thumbnail in the feed test: the middle view count and the middle age of
 * the videos around it, so nothing in the text gives away which one is yours. Empty when the
 * others show nothing either.
 */
export function typicalMeta(videos: ReadonlyArray<{ viewCount: number | null; publishedAt: string | null }>, now = Date.now()): string {
  const views = median(videos.flatMap((v) => (v.viewCount !== null ? [v.viewCount] : [])));
  const published = median(videos.flatMap((v) => (v.publishedAt ? [new Date(v.publishedAt).getTime()] : [])));
  return [views !== null ? compactViews(views) : null, published !== null ? timeAgo(new Date(published).toISOString(), now) : null].filter(Boolean).join(' · ');
}
