import type { DesignEvent } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { keys } from './keys';

/** The whole project history, oldest first. */
export function useProjectEvents(projectId: string) {
  return useQuery({ queryKey: keys.projectEvents(projectId), queryFn: () => api.get<DesignEvent[]>(`/projects/${projectId}/events`) });
}

/** Picking an option to work on; the history records it with the first change on that option (docs/08 #15). */
export function useSelectOption(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (optionId: string) => api.post<void>(`/projects/${projectId}/select-option`, { optionId }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.projectAll(projectId) }),
  });
}

