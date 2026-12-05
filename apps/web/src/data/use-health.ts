import type { Health } from '@thumbdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

const CHECK_EVERY_MS = 30_000;

/** The running app's version. Polled so an open page notices an update installed behind it. */
export function useHealth() {
  return useQuery({ queryKey: ['health'], queryFn: () => api.get<Health>('/health'), refetchInterval: CHECK_EVERY_MS, staleTime: CHECK_EVERY_MS });
}

/** "Version 333c74d · installed 05/12/2026, 07:20" in the viewer's local time. */
export function versionLabel(health: Health): string {
  if (!health.builtAt) return `Version ${health.version}`;
  const when = new Date(health.builtAt).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
  return `Version ${health.version} · installed ${when}`;
}
