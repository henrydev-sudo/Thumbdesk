import type { Channel, ChannelIdentity, IdeaReference, LayerKind, Project, SourceImage } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, uploadBinary } from '@/lib/api';
import { keys } from '@/data/keys';

/** `channelId` moves the project to one of the saved channels. */
export type ProjectFields = Partial<Pick<Project, 'description' | 'videoTitle' | 'fileName' | 'standardId' | 'channelId' | 'templateId'>>;

export function useUpdateProject(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (fields: ProjectFields) => api.patch<Project>(`/projects/${projectId}`, fields),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
      void queryClient.invalidateQueries({ queryKey: keys.projects });
      void queryClient.invalidateQueries({ queryKey: keys.channels });
    },
  });
}

/** The saved channels, each with its design identity. */
export function useChannels() {
  return useQuery({ queryKey: keys.channels, queryFn: () => api.get<Channel[]>('/channels') });
}

/** After a channel changes: the list, and every open project (card 1 shows the channel's identity). */
function useRefreshChannels() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: keys.channels });
    void queryClient.invalidateQueries({ queryKey: ['p'] });
  };
}

export function useCreateChannel() {
  const refresh = useRefreshChannels();
  return useMutation({ mutationFn: (input: { name: string; identity: ChannelIdentity | null }) => api.post<Channel>('/channels', input), onSuccess: refresh });
}

export function useUpdateChannel() {
  const refresh = useRefreshChannels();
  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: { name?: string; identity?: ChannelIdentity | null } }) => api.patch<Channel>(`/channels/${id}`, changes),
    onSuccess: refresh,
  });
}

export function uploadSourceImage(projectId: string, layerKind: LayerKind, file: File, onProgress: (f: number) => void): Promise<SourceImage> {
  const query = new URLSearchParams({ layerKind, fileName: file.name });
  return uploadBinary<SourceImage>(`/projects/${projectId}/source-images?${query.toString()}`, file, onProgress);
}

/** Moves a picture to another zone; the stored original does not change. */
export function useMoveSourceImage(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ sourceImageId, layerKind }: { sourceImageId: string; layerKind: LayerKind }) => api.patch<SourceImage>(`/source-images/${sourceImageId}`, { layerKind }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.project(projectId) }),
  });
}

export function useRemoveSourceImage(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (sourceImageId: string) => api.delete<void>(`/source-images/${sourceImageId}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.project(projectId) }),
  });
}

export function useRemoveIdeaReference(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ideaReferenceId: string) => api.delete<void>(`/idea-references/${ideaReferenceId}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.project(projectId) }),
  });
}

export function useAddIdeaReference(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    /** A picture the user uploads, or a YouTube link whose thumbnail the server fetches. */
    mutationFn: async (input: { file: File; learnNote: string } | { url: string; learnNote: string }) => {
      if ('url' in input) return api.post<IdeaReference>(`/projects/${projectId}/idea-references`, input);
      const uploaded = await uploadBinary<{ id: string }>('/files?kind=image', input.file);
      return api.post<IdeaReference>(`/projects/${projectId}/idea-references`, { fileId: uploaded.id, learnNote: input.learnNote });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.project(projectId) }),
  });
}
