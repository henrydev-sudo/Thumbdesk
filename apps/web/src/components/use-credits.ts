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

/** The price in millicredits of work that runs these agents (or the topic analysis); 0 when nothing is charged. */
export function priceOf(summary: CreditSummary | undefined, work: ReadonlyArray<AgentId | PriceKey>): number {
  if (!summary?.isBillingOn) return 0;
  return work.reduce((sum, item) => {
    // An agent is priced by its own key; code agents (export, copyright, test) have none.
    const key = (PRICE_KEYS as readonly string[]).includes(item) ? (item as PriceKey) : null;
    if (!key || summary.freeKeys.includes(key)) return sum;
    return sum + (summary.prices[key] ?? 0);
  }, 0);
}

/**
 * The end of an AI button's label: " · 0.12 credit", or nothing when the work is free here
 * (single-user mode, or simulated agents). The button then says what will happen.
 */
export function priceSuffix(summary: CreditSummary | undefined, work: ReadonlyArray<AgentId | PriceKey>): string {
  const priceMc = priceOf(summary, work);
  return priceMc > 0 ? ` · ${formatCredits(priceMc)} credit` : '';
}

export function usePriceSuffix(work: ReadonlyArray<AgentId | PriceKey>): string {
  return priceSuffix(useCreditSummary().data, work);
}
