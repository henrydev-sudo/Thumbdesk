import type { AgentId, AgentRun, AgentState, TeamId, TeamRun } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api } from '@/lib/api';
import { keys } from './keys';

/**
 * Polls the project's agent state while an agent or a team is working. When the work
 * finishes, every other query of the project is refreshed once.
 */
export function useAgentState(projectId: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: keys.agentState(projectId),
    queryFn: () => api.get<AgentState>(`/projects/${projectId}/agent-state`),
    refetchInterval: (q) => {
      const data = q.state.data;
      return data && (data.runningAgentId || data.activeTeamRun?.status === 'running') ? 500 : false;
    },
  });
  const data = query.data;
  const isWorking = Boolean(data && (data.runningAgentId || data.activeTeamRun?.status === 'running'));
  const signature = data ? data.latest.map((r) => `${r.id}:${r.status}:${r.decision ?? ''}`).join('|') + `|${data.activeTeamRun?.id ?? ''}:${data.activeTeamRun?.status ?? ''}` : '';
  const previous = useRef<{ isWorking: boolean; signature: string } | null>(null);

  useEffect(() => {
    const before = previous.current;
    previous.current = { isWorking, signature };
    if (!before) return;
    if ((before.isWorking && !isWorking) || (!isWorking && before.signature !== signature)) {
      void queryClient.invalidateQueries({
        queryKey: keys.projectAll(projectId),
        predicate: (q) => q.queryKey[2] !== 'agent-state',
      });
    }
  }, [isWorking, signature, projectId, queryClient]);

  return { ...query, isWorking };
}

export function latestRun(state: AgentState | undefined, agentId: AgentId): AgentRun | undefined {
  return state?.latest.find((r) => r.agentId === agentId);
}

export function useRunAgent(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { agentId: AgentId; optionId?: string; input?: Record<string, unknown> }) => api.post<AgentRun>(`/projects/${projectId}/agent-runs`, body),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.agentState(projectId) }),
  });
}

export function useRunTeam(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { team: TeamId; optionId?: string }) => api.post<TeamRun>(`/projects/${projectId}/team-runs`, body),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.agentState(projectId) }),
  });
}

/** Stops the agent or team that is working. Nothing was written to the design yet, so nothing is undone. */
export function useStopAgents(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<AgentState>(`/projects/${projectId}/agent-runs/stop`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.agentState(projectId) }),
  });
}

/** Keep or Discard. Both are written to the history by the API. */
export function useDecide(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, id, decision }: { kind: 'run' | 'team'; id: string; decision: 'kept' | 'discarded' }) =>
      api.post<unknown>(kind === 'run' ? `/agent-runs/${id}/decision` : `/team-runs/${id}/decision`, { decision }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.projectAll(projectId) }),
  });
}
