import type { Lesson, LessonAgentId, LessonScope, ProjectLessons } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { keys } from './keys';

/** The lessons of the project's channel and topic: in use, and waiting for a decision. */
export function useProjectLessons(projectId: string) {
  return useQuery({ queryKey: keys.lessons(projectId), queryFn: () => api.get<ProjectLessons>(`/projects/${projectId}/lessons`) });
}

/** Lessons belong to a channel or a topic, so other open projects read them too. */
function useRefreshLessons(projectId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['p'], predicate: (q) => q.queryKey[2] === 'lessons' });
    void queryClient.invalidateQueries({ queryKey: keys.projectEvents(projectId) });
  };
}

export function useAddLesson(projectId: string) {
  const refresh = useRefreshLessons(projectId);
  return useMutation({
    mutationFn: (input: { scope: LessonScope; agentId: LessonAgentId | null; text: string }) => api.post<Lesson>(`/projects/${projectId}/lessons`, input),
    onSuccess: refresh,
  });
}

/** Keep or Discard a lesson the coach proposed. Both are written to the history by the API. */
export function useDecideLesson(projectId: string) {
  const refresh = useRefreshLessons(projectId);
  return useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'kept' | 'discarded' }) => api.post<Lesson>(`/lessons/${id}/decision`, { decision }),
    onSettled: refresh,
  });
}

/** Keep or Discard several proposed lessons at once; the API logs one decision per lesson. */
export function useDecideLessons(projectId: string) {
  const refresh = useRefreshLessons(projectId);
  return useMutation({
    mutationFn: ({ ids, decision }: { ids: string[]; decision: 'kept' | 'discarded' }) => api.post<Lesson[]>('/lessons/decisions', { ids, decision }),
    onSettled: refresh,
  });
}

export function useRetireLesson(projectId: string) {
  const refresh = useRefreshLessons(projectId);
  return useMutation({ mutationFn: (id: string) => api.delete<void>(`/lessons/${id}`), onSettled: refresh });
}
