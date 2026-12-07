import type { CreateOrganizationResult, CreditPrices, GrantCreditsRequest, ModelPrice, OrganizationSummary, OrganizationUsage, TemporaryPassword } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const organizationsKey = ['admin', 'organizations'] as const;
const pricesKey = ['admin', 'credit-prices'] as const;
const adminUsageKey = ['admin', 'usage'] as const;

export function useOrganizations() {
  return useQuery({ queryKey: organizationsKey, queryFn: () => api.get<OrganizationSummary[]>('/admin/organizations') });
}

export function useCreateOrganization() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; ownerName: string; ownerEmail: string }) => api.post<CreateOrganizationResult>('/admin/organizations', input),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: organizationsKey }),
  });
}

export function useSetOrganizationStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; status: 'active' | 'suspended' }) => api.patch<OrganizationSummary>(`/admin/organizations/${input.id}`, { status: input.status }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: organizationsKey }),
  });
}

export function useResetOwnerPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; resetTotp: boolean }) => api.post<TemporaryPassword>(`/admin/organizations/${input.id}/reset-owner-password`, { resetTotp: input.resetTotp }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: organizationsKey }),
  });
}

export function useAddCredits() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; request: GrantCreditsRequest }) => api.post<OrganizationSummary>(`/admin/organizations/${input.id}/credits`, input.request),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: organizationsKey });
      void queryClient.invalidateQueries({ queryKey: adminUsageKey });
    },
  });
}


export function useCreditPrices() {
  return useQuery({ queryKey: pricesKey, queryFn: () => api.get<CreditPrices>('/admin/credit-prices') });
}

export function useSaveCreditPrices() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { baseVersion: number; prices: Record<string, number>; modelPrices: Record<string, ModelPrice>; ownKeyPercent: number }) => api.put<CreditPrices>('/admin/credit-prices', input),
    onSuccess: (saved) => queryClient.setQueryData(pricesKey, saved),
  });
}


export function useAdminUsage(range: { from: string; to: string }) {
  return useQuery({
    queryKey: [...adminUsageKey, range.from, range.to],
    queryFn: () => api.get<{ from: string; to: string; organizations: OrganizationUsage[] }>(`/admin/usage?${new URLSearchParams(range).toString()}`),
  });
}
