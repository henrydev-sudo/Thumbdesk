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
