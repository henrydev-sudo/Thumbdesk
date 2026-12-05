import type { Channel, IdeaReference, LayerKind, Project, SourceImage } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, uploadBinary } from '@/lib/api';
import { keys } from '@/data/keys';

/** `channelName` sets the project's channel by name; a name not used before makes a new channel. */
export type ProjectFields = Partial<Pick<Project, 'description' | 'videoTitle' | 'fileName' | 'standardId'>> & { channelName?: string };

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

/** Channels other projects are on, offered as suggestions in the Channel field. */
export function useChannels() {
  return useQuery({ queryKey: keys.channels, queryFn: () => api.get<Channel[]>('/channels') });
}

export function uploadSourceImage(projectId: string, layerKind: LayerKind, file: File, onProgress: (f: number) => void): Promise<SourceImage> {
  const query = new URLSearchParams({ layerKind, fileName: file.name });
  return uploadBinary<SourceImage>(`/projects/${projectId}/source-images?${query.toString()}`, file, onProgress);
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
