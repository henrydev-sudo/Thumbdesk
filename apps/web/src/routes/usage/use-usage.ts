import type { UsageReport } from '@thumbdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type UsageRange = { from: string; to: string };

export function rangeQuery(range: UsageRange): string {
  return new URLSearchParams({ from: range.from, to: range.to }).toString();
}

export function useUsage(range: UsageRange) {
  return useQuery({ queryKey: ['usage', range.from, range.to], queryFn: () => api.get<UsageReport>(`/usage?${rangeQuery(range)}`) });
}
