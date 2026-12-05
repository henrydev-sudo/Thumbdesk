import type { Standard, StandardCriterion, StandardReference, StandardSummary, StandardTemplate, TemplateLayout, TemplateStarterKey } from '@thumbdesk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, uploadBinary } from '@/lib/api';
import { keys } from '@/data/keys';

export function useStandardList() {
  return useQuery({ queryKey: keys.standards, queryFn: () => api.get<StandardSummary[]>('/standards') });
}

export function useStandard(standardId: string | null) {
  return useQuery({
    queryKey: keys.standard(standardId ?? 'none'),
    queryFn: () => api.get<Standard>(`/standards/${standardId}`),
    enabled: Boolean(standardId),
  });
}

/** After any change: the list, the standard, and every open project (card 3 and scores read it). */
function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: keys.standards });
    void queryClient.invalidateQueries({ queryKey: ['p'] });
  };
}

export function useCreateStandard() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (name: string) => api.post<Standard>('/standards', { name }), onSuccess: refresh });
}

export function useUpdateStandard(standardId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (changes: { name?: string; description?: string }) => api.patch<Standard>(`/standards/${standardId}`, changes),
    onSuccess: refresh,
  });
}

export function useSaveCriteria(standardId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (criteria: StandardCriterion[]) => api.post<Standard>(`/standards/${standardId}/versions`, { criteria }),
    onSuccess: refresh,
  });
}

export function useRemoveStandard() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (standardId: string) => api.delete<void>(`/standards/${standardId}`), onSuccess: refresh });
}

/** File name without its extension, as the picture's first name. */
function labelFromFileName(name: string): string {
  return name.replace(/\.[a-z0-9]+$/i, '').slice(0, 80) || 'Reference';
}

export function useAddReference(standardId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (file: File) => {
      const uploaded = await uploadBinary<{ id: string }>('/files?kind=image', file);
      return api.post<StandardReference>(`/standards/${standardId}/references`, { fileId: uploaded.id, label: labelFromFileName(file.name) });
    },
    onSettled: refresh,
  });
}

export type ReferenceChanges = Partial<Pick<StandardReference, 'label' | 'channelTitle' | 'viewCount' | 'ctrBp'>>;

export function useUpdateReference() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: ReferenceChanges }) => api.patch<StandardReference>(`/standard-references/${id}`, changes),
    onSettled: refresh,
  });
}

export function useRemoveReference() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (id: string) => api.delete<void>(`/standard-references/${id}`), onSettled: refresh });
}

export type NewTemplate = { from: 'starter'; starter: TemplateStarterKey } | { from: 'design'; optionId: string; name: string };

export function useAddTemplate(standardId: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (input: NewTemplate) => api.post<StandardTemplate>(`/standards/${standardId}/templates`, input), onSuccess: refresh });
}

export type TemplateChanges = { name?: string; note?: string; layout?: TemplateLayout };

export function useUpdateTemplate() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: TemplateChanges }) => api.patch<StandardTemplate>(`/standard-templates/${id}`, changes),
    onSuccess: refresh,
  });
}

export function useRemoveTemplate() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (id: string) => api.delete<void>(`/standard-templates/${id}`), onSuccess: refresh });
}
