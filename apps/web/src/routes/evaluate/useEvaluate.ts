import type { AbTest, AgentRun, Project } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { keys } from '@/data/keys';

export type { OptionEvaluation } from '@/data/use-evaluations';

export function useScore(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (optionId: string) => api.post<AgentRun>(`/design-options/${optionId}/evaluations`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.agentState(projectId) }),
  });
}

export function useApprove(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<Project>(`/projects/${projectId}/approve`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.projectAll(projectId) }),
  });
}

export function useAbTest(projectId: string) {
  return useQuery({
    queryKey: keys.abTest(projectId),
    queryFn: () => api.get<AbTest | null>(`/projects/${projectId}/ab-tests/latest`),
    refetchInterval: (q) => (q.state.data?.status === 'active' || q.state.data?.status === 'pending' ? 400 : false),
  });
}

export function useStartAbTest(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { method: AbTest['method']; optionAId: string; optionBId: string; durationDays: number }) => api.post<AgentRun>(`/projects/${projectId}/ab-tests`, body),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: keys.agentState(projectId) });
      window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: keys.abTest(projectId) }), 300);
    },
  });
}

export function useStopAbTest(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (testId: string) => api.post<AbTest>(`/ab-tests/${testId}/stop`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.abTest(projectId) }),
  });
}
