import type { AddFeedVideosResult, FeedVideo } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { keys } from '@/data/keys';

export function useFeedVideos(projectId: string) {
  return useQuery({ queryKey: keys.feedVideos(projectId), queryFn: () => api.get<FeedVideo[]>(`/projects/${projectId}/feed-videos`) });
}

export function useAddFeedVideos(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (url: string) => api.post<AddFeedVideosResult>(`/projects/${projectId}/feed-videos`, { url }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.feedVideos(projectId) }),
  });
}

export function useRemoveFeedVideo(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/feed-videos/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.feedVideos(projectId) }),
  });
}

export function useClearFeed(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<void>(`/projects/${projectId}/feed-videos`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.feedVideos(projectId) }),
  });
}
