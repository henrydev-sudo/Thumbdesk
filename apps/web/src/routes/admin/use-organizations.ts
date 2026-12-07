import type { CreateOrganizationResult, OrganizationSummary, TemporaryPassword } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const organizationsKey = ['admin', 'organizations'] as const;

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
