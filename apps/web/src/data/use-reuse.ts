import type { AttachChannelAssetRequest, ChannelAsset, ChannelAssetKind, CopySource, Project, SourceImage, UpdateChannelAssetRequest } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, uploadBinary } from '@/lib/api';
import { navigate, screenPath } from '@/lib/router';
import { keys } from './keys';

/** Reusing earlier work (docs/12 #4, #5): a new thumbnail from a design, the channel's asset shelf. */

const channelAssetsKey = (channelId: string) => ['channels', channelId, 'assets'] as const;

/** What the copy starts from, in words for the confirm row and the Export button. */
export function copySourceNote(source: CopySource): string {
  return source.isApproved
    ? `Bản mới dùng phương án ${source.optionLabel} đã duyệt.`
    : `Dự án này chưa có phương án nào được duyệt, nên bản mới dùng phương án ${source.optionLabel} đang làm.`;
}

/** "Start a new thumbnail from this design": one new project in the same channel, opened at Design. */
export function useCopyDesign() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.post<Project>(`/projects/${projectId}/copy`, {}),
    onSuccess: (project) => {
      void queryClient.invalidateQueries({ queryKey: keys.projects });
      navigate(screenPath(project.id, 'design'));
    },
  });
}

export function useChannelAssets(channelId: string | null) {
  return useQuery({
    queryKey: channelAssetsKey(channelId ?? 'none'),
    queryFn: () => api.get<ChannelAsset[]>(`/channels/${channelId}/assets`),
    enabled: Boolean(channelId),
  });
}

/** Stores a picture on the channel's shelf, once with its sha256. */
export function uploadChannelAsset(channelId: string, input: { kind: ChannelAssetKind; name: string; file: File }, onProgress: (f: number) => void): Promise<ChannelAsset> {
  const query = new URLSearchParams({ kind: input.kind, name: input.name, fileName: input.file.name });
  return uploadBinary<ChannelAsset>(`/channels/${channelId}/assets?${query.toString()}`, input.file, onProgress);
}

export function useChannelAssetActions(channelId: string) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: channelAssetsKey(channelId) });
  const update = useMutation({
    mutationFn: ({ id, ...body }: UpdateChannelAssetRequest & { id: string }) => api.patch<ChannelAsset>(`/channel-assets/${id}`, body),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete<void>(`/channel-assets/${id}`),
    onSuccess: refresh,
  });
  return { update, remove, refresh };
}

/** Puts a shelf asset in the project as a source image pointing at the same stored file. */
export function useAttachChannelAsset(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: AttachChannelAssetRequest) => api.post<SourceImage>(`/projects/${projectId}/source-images/from-channel-asset`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.project(projectId) }),
  });
}

