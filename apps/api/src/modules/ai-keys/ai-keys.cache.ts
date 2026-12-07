import type { AiKeyProvider } from '@thumbdesk/shared';
import { currentContext } from '../../lib/request-context.js';

/**
 * Each organisation's own AI keys, opened, in memory: picking a provider stays synchronous.
 * Filled from the database at start-up and replaced on every change. One API process owns it.
 */
const cache = new Map<string, Partial<Record<AiKeyProvider, string>>>();

/** The keys of this request's organisation; none outside a request (they belong to nobody then). */
export function ownAiKey(provider: AiKeyProvider, organizationId: string | null = currentContext()?.organizationId ?? null): string | null {
  return (organizationId ? cache.get(organizationId)?.[provider] : undefined) ?? null;
}

export function putOwnAiKey(organizationId: string, provider: AiKeyProvider, key: string | null): void {
  const forOrg = { ...cache.get(organizationId) };
  if (key) forOrg[provider] = key;
  else delete forOrg[provider];
  cache.set(organizationId, forOrg);
}

/** Tests start with no keys. */
export function clearAiKeyCache(): void {
  cache.clear();
}
