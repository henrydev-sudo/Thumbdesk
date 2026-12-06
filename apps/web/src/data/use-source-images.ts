import type { LayerKind, SourceImage, SourceImageFromLinkRequest } from '@thumbdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, uploadBinary } from '@/lib/api';
import { keys } from './keys';

/** Uploads one original into a zone. The server stores it once with its sha256 (trust rule 1). */
export function uploadSourceImage(projectId: string, layerKind: LayerKind, file: File, onProgress: (f: number) => void): Promise<SourceImage> {
  const query = new URLSearchParams({ layerKind, fileName: file.name });
  return uploadBinary<SourceImage>(`/projects/${projectId}/source-images?${query.toString()}`, file, onProgress);
}

/** The server downloads a picture from a public https link and keeps it like an upload. */
export function useAddImageFromLink(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SourceImageFromLinkRequest) => api.post<SourceImage>(`/projects/${projectId}/source-images/from-link`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.project(projectId) }),
  });
}

/** A pasted text that is one https link, or null. */
export function linkFromText(text: string): string | null {
  const trimmed = text.trim();
  return /^https:\/\/\S+$/i.test(trimmed) ? trimmed : null;
}
