import type { AiKeyProvider, AiKeys, SetAllowanceRequest, TeamMember, TemporaryPassword } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const teamKey = ['team'] as const;

export function useTeam() {
  return useQuery({ queryKey: teamKey, queryFn: () => api.get<TeamMember[]>('/team') });
}

export function useAddMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; email: string }) => api.post<{ member: TeamMember; password: TemporaryPassword }>('/team/members', input),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: teamKey }),
  });
}

export function useSetMemberDisabled() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; isDisabled: boolean }) => api.patch<TeamMember>(`/team/members/${input.id}`, { isDisabled: input.isDisabled }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: teamKey }),
  });
}

export function useResetMemberPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; resetTotp: boolean }) => api.post<TemporaryPassword>(`/team/members/${input.id}/reset-password`, { resetTotp: input.resetTotp }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: teamKey }),
  });
}

export function useSetAllowance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; limit: SetAllowanceRequest }) => api.put<TeamMember>(`/team/members/${input.id}/allowance`, input.limit),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: teamKey });
      void queryClient.invalidateQueries({ queryKey: ['credits'] });
    },
  });
}

const aiKeysKey = ['team', 'ai-keys'] as const;

/** The organisation's own AI keys: which are set (last four characters) and the fee for work done with them. */
export function useAiKeys(isEnabled: boolean) {
  return useQuery({ queryKey: aiKeysKey, queryFn: () => api.get<AiKeys>('/team/ai-keys'), enabled: isEnabled });
}

export function useSaveAiKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { provider: AiKeyProvider; key: string | null }) =>
      input.key === null ? api.delete<AiKeys>(`/team/ai-keys/${input.provider}`) : api.put<AiKeys>(`/team/ai-keys/${input.provider}`, { key: input.key }),
    onSuccess: (keys) => {
      queryClient.setQueryData(aiKeysKey, keys);
      // Prices and which agents can run for real depend on the keys.
      void queryClient.invalidateQueries({ queryKey: ['credits'] });
      void queryClient.invalidateQueries({ queryKey: ['agents'] });
    },
  });
}
