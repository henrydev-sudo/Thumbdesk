import type { Evaluation } from '@thumbdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { keys } from './keys';

export type OptionEvaluation = { optionId: string; evaluation: Evaluation | null; isCurrent: boolean };

export function useEvaluations(projectId: string) {
  return useQuery({ queryKey: keys.evaluations(projectId), queryFn: () => api.get<OptionEvaluation[]>(`/projects/${projectId}/evaluations`) });
}

