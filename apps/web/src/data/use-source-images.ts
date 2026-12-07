import type { LayerKind, SourceImage, SourceImageFromLinkRequest } from '@thumbdesk/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, uploadBinary } from '@/lib/api';
import { keys } from './keys';

/** Uploads one original into a zone. The server stores it once with its sha256 (trust rule 1). */
export function uploadSourceImage(projectId: string, layerKind: LayerKind, file: File, onProgress: (f: number) => void, note?: string): Promise<SourceImage> {
  const query = new URLSearchParams({ layerKind, fileName: file.name });
  // Where the picture came from, kept with the original, e.g. "frame 01:23.4 of interview.mp4".
  if (note) query.set('note', note);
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

/**
 * The pictures in a paste, named by the time: clipboard pictures all arrive as "image.png".
 * Resources and Design both use it, so a pasted picture is kept the same way on both.
 */
export function clipboardImages(data: DataTransfer | null): File[] {
  const files = [...(data?.files ?? [])].filter((f) => f.type.startsWith('image/'));
  const time = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
  return files.map((f, i) => new File([f], `pasted-${time}${files.length > 1 ? `-${i + 1}` : ''}.${f.type.split('/')[1] ?? 'png'}`, { type: f.type }));
}

/** A pasted text that is one https link, or null. */
export function linkFromText(text: string): string | null {
  const trimmed = text.trim();
  return /^https:\/\/\S+$/i.test(trimmed) ? trimmed : null;
}
