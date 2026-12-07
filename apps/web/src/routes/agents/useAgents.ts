import type { ActiveAgentId, AgentActivity, AgentConfig, AgentsOverview, Lesson, SaveAgentSettingsRequest } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const agentsKey = ['agents'] as const;
const activityKey = (agentId: ActiveAgentId) => ['agents', agentId, 'activity'] as const;

/** Every agent with its settings, what it is now and its numbers. */
export function useAgents() {
  return useQuery({ queryKey: agentsKey, queryFn: () => api.get<AgentsOverview>('/agents') });
}

/** Recent runs, the lessons it reads and its saved versions. */
export function useAgentActivity(agentId: ActiveAgentId) {
  return useQuery({ queryKey: activityKey(agentId), queryFn: () => api.get<AgentActivity>(`/agents/${agentId}/activity`) });
}

export function useSaveAgentSettings(agentId: ActiveAgentId) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveAgentSettingsRequest) => api.put<AgentConfig>(`/agents/${agentId}/settings`, body),
    onSuccess: (saved) => {
      queryClient.setQueryData<AgentsOverview>(agentsKey, (old) => (old ? { ...old, agents: old.agents.map((a) => (a.agentId === agentId ? saved : a)) } : old));
      void queryClient.invalidateQueries({ queryKey: agentsKey });
      // The app bar's AI status says whether any agent asks Claude.
      void queryClient.invalidateQueries({ queryKey: ['ai-gateway-status'] });
    },
  });
}

/** Lessons are shared with the projects of their channel or topic, so their lists refresh too. */
function useRefreshLessons(agentId: ActiveAgentId) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: activityKey(agentId) });
    void queryClient.invalidateQueries({ queryKey: ['p'], predicate: (q) => q.queryKey[2] === 'lessons' });
  };
}

export function useDecideAgentLesson(agentId: ActiveAgentId) {
  const refresh = useRefreshLessons(agentId);
  return useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'kept' | 'discarded' }) => api.post<Lesson>(`/lessons/${id}/decision`, { decision }),
    onSettled: refresh,
  });
}

export function useRetireAgentLesson(agentId: ActiveAgentId) {
  const refresh = useRefreshLessons(agentId);
  return useMutation({ mutationFn: (id: string) => api.delete<void>(`/lessons/${id}`), onSettled: refresh });
}
