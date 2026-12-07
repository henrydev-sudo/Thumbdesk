import type { ChannelTextStyle, CreateChannelTextStyleRequest } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { keys } from './keys';

/** A channel's named text styles (docs/12 #8). */
export function useChannelTextStyles(channelId: string | null) {
  return useQuery({
    queryKey: keys.channelTextStyles(channelId ?? ''),
    queryFn: () => api.get<ChannelTextStyle[]>(`/channels/${channelId}/text-styles`),
    enabled: Boolean(channelId),
  });
}

export function useSaveChannelTextStyle(channelId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateChannelTextStyleRequest) => api.post<ChannelTextStyle>(`/channels/${channelId}/text-styles`, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.channelTextStyles(channelId) }),
  });
}

export function useRemoveChannelTextStyle(channelId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/text-styles/${id}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.channelTextStyles(channelId) }),
  });
}
