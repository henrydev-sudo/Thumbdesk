import { formatCredits, PRICE_KEYS, type AgentId, type CreditSummary, type PriceKey } from '@thumbdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const creditSummaryKey = ['credits', 'summary'] as const;

/** What the signed-in person may spend, and the prices of AI work (docs/09 section 4.5). */
export function useCreditSummary(isEnabled = true) {
  return useQuery({
    queryKey: creditSummaryKey,
    queryFn: () => api.get<CreditSummary>('/credits/summary'),
    enabled: isEnabled,
    // Runs started by teammates move the balance too.
    refetchInterval: 30_000,
  });
}

/** Work that has a price: an agent run, or a price key itself (the topic analysis, an AI photo edit). */
export type PricedWork = AgentId | PriceKey;

/** The price in millicredits of this work; 0 when nothing is charged. */
export function priceOf(summary: CreditSummary | undefined, work: ReadonlyArray<PricedWork>): number {
  if (!summary?.isBillingOn) return 0;
  return work.reduce((sum, item) => {
    // An agent whose id is a price key is priced by it; other agents are free.
    const key: PriceKey | null = (PRICE_KEYS as readonly string[]).includes(item) ? (item as PriceKey) : null;
    if (!key || summary.freeKeys.includes(key)) return sum;
    return sum + (summary.prices[key] ?? 0);
  }, 0);
}

/**
 * The end of an AI button's label: " · 0.12 credit", or nothing when the work is free here
 * (single-user mode, or simulated agents). The button then says what will happen.
 */
export function priceSuffix(summary: CreditSummary | undefined, work: ReadonlyArray<PricedWork>): string {
  const priceMc = priceOf(summary, work);
  return priceMc > 0 ? ` · ${formatCredits(priceMc)} credit` : '';
}

export function usePriceSuffix(work: ReadonlyArray<PricedWork>): string {
  return priceSuffix(useCreditSummary().data, work);
}
