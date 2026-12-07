import type { AiGatewayStatus } from '@thumbdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

const CHECK_EVERY_MS = 4000;

/** Who answers the agents right now (the AI gateway). Polled: a connection comes and goes. */
export function useAiStatus() {
  return useQuery({ queryKey: ['ai-gateway-status'], queryFn: () => api.get<AiGatewayStatus>('/ai-gateway/status'), refetchInterval: CHECK_EVERY_MS, staleTime: CHECK_EVERY_MS });
}
