import type { LatestEvaluation } from '@thumbdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { keys } from './keys';

/** `isKept`: a real score kept for this version; scoring again waits for a change. */
export type OptionEvaluation = { optionId: string } & LatestEvaluation;

export function useEvaluations(projectId: string) {
  return useQuery({ queryKey: keys.evaluations(projectId), queryFn: () => api.get<OptionEvaluation[]>(`/projects/${projectId}/evaluations`) });
}

