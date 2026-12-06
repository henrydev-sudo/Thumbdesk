import type { AbTest, AgentRun, ApproveRequest, DesignOption, Project } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, uploadBinary } from '@/lib/api';
import { loadDocumentAssets } from '@/canvas/assets';
import { renderPng } from '@/canvas/render';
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
    mutationFn: (body: ApproveRequest = {}) => api.post<Project>(`/projects/${projectId}/approve`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.projectAll(projectId) }),
  });
}

export function useAbTest(projectId: string) {
  return useQuery({
    queryKey: keys.abTest(projectId),
    queryFn: () => api.get<AbTest | null>(`/projects/${projectId}/ab-tests/latest`),
    // Only the simulated runner adds days by itself; a YouTube test waits for the user.
    refetchInterval: (q) => (q.state.data?.isSimulated && (q.state.data.status === 'active' || q.state.data.status === 'pending') ? 400 : false),
  });
}

export function useStartAbTest(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    /**
     * For a YouTube test each option is rendered here, with the same renderer as the export,
     * and uploaded; the server makes the JPG for YouTube from it.
     */
    mutationFn: async ({ method, options, durationDays }: { method: AbTest['method']; options: DesignOption[]; durationDays: number }) => {
      const [a, b, c] = options;
      if (!a || !b) throw new Error('Chọn ít nhất hai phương án.');
      let compositeFileIds: Record<string, string> | undefined;
      if (method === 'youtube_test') {
        compositeFileIds = {};
        for (const option of options) {
          const png = await renderPng(option.document, await loadDocumentAssets(option.document));
          compositeFileIds[option.id] = (await uploadBinary<{ id: string }>('/files?kind=png', png)).id;
        }
      }
      return api.post<AgentRun>(`/projects/${projectId}/ab-tests`, {
        method,
        optionAId: a.id,
        optionBId: b.id,
        ...(c ? { optionCId: c.id } : {}),
        durationDays,
        ...(compositeFileIds ? { compositeFileIds } : {}),
      });
    },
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

export type AbTestResultsInput = {
  testId: string;
  results: Array<{ optionId: string; watchTimeShareBp: number; impressions: number | null; ctrBp: number | null }>;
  winnerOptionId: string | null;
};

export function useSaveAbTestResults(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ testId, ...body }: AbTestResultsInput) => api.post<AbTest>(`/ab-tests/${testId}/results`, body),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: keys.abTest(projectId) });
      void queryClient.invalidateQueries({ queryKey: keys.projectAll(projectId) });
    },
  });
}
