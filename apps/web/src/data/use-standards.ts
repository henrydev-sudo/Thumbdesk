import type { Standard, StandardAnalysis, StandardCriterion, StandardReference, StandardSummary, StandardTemplate, TemplateGuide, TemplateLayout, TemplateStarterKey } from '@thumbdesk/shared';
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

export type ReferenceNumbers = { label: string; channelTitle: string | null; viewCount: number | null; ctrBp: number | null };

/** Uploads one picture without adding it to the topic yet: the user types its numbers first. */
export function useStageReferenceFile() {
  return useMutation({ mutationFn: (file: File) => uploadBinary<{ id: string }>('/files?kind=image', file).then((uploaded) => ({ fileId: uploaded.id, label: labelFromFileName(file.name) })) });
}

export function useAddStagedReference(standardId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ fileId, numbers }: { fileId: string; numbers: ReferenceNumbers }) => {
      const body = { fileId, label: numbers.label, ...(numbers.channelTitle ? { channelTitle: numbers.channelTitle } : {}), ...(numbers.viewCount !== null ? { viewCount: numbers.viewCount } : {}), ...(numbers.ctrBp !== null ? { ctrBp: numbers.ctrBp } : {}) };
      return api.post<StandardReference>(`/standards/${standardId}/references`, body);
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

export type TemplateChanges = { name?: string; note?: string; layout?: TemplateLayout; guide?: TemplateGuide | null };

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

/** The research agent's latest reading of the topic's standard thumbnails; polled while it works. */
export function useStandardAnalysis(standardId: string) {
  return useQuery({
    queryKey: keys.standardAnalysis(standardId),
    queryFn: () => api.get<StandardAnalysis | null>(`/standards/${standardId}/analysis`),
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 1500 : false),
  });
}

export function useStartAnalysis(standardId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<StandardAnalysis>(`/standards/${standardId}/analyses`, {}),
    onSuccess: (analysis) => queryClient.setQueryData(keys.standardAnalysis(standardId), analysis),
    onError: () => void queryClient.invalidateQueries({ queryKey: keys.standardAnalysis(standardId) }),
  });
}

type Decision = 'kept' | 'discarded';

export function useDecideCriteria() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ analysisId, decision }: { analysisId: string; decision: Decision }) => api.post<StandardAnalysis>(`/standard-analyses/${analysisId}/criteria-decision`, { decision }),
    onSettled: refresh,
  });
}

export function useDecideTemplate() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ templateId, decision }: { templateId: string; decision: Decision }) => api.post<StandardTemplate>(`/standard-templates/${templateId}/decision`, { decision }),
    onSettled: refresh,
  });
}
