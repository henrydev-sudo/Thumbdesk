import type { AgentRun } from '@thumbdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { keys } from '@/data/keys';

/** A quick draft score of one option (docs/12 #13): shown, never used for approval. */
export function useDraftScore(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (optionId: string) => api.post<AgentRun>(`/design-options/${optionId}/evaluations`, { isDraft: true }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.agentState(projectId) }),
  });
}
