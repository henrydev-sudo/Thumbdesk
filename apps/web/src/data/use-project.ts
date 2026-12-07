import type { DesignOption, ProjectBundle, ProjectSummary, User } from '@thumbdesk/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api } from '@/lib/api';
import { keys } from './keys';

export function useProject(projectId: string) {
  return useQuery({ queryKey: keys.project(projectId), queryFn: () => api.get<ProjectBundle>(`/projects/${projectId}`) });
}

export function useRecentProjects() {
  return useQuery({ queryKey: keys.projects, queryFn: () => api.get<ProjectSummary[]>('/projects') });
}

/** The option the user is working on: the selected one, else B, else the first. */
export function selectedOption(bundle: ProjectBundle | undefined): DesignOption | undefined {
  if (!bundle) return undefined;
  return bundle.options.find((o) => o.id === bundle.project.selectedOptionId) ?? bundle.options.find((o) => o.label === 'B') ?? bundle.options[0];
}

/** Names for provenance labels: user id → name, source image id → file stem. */
export function useNameMaps(bundle: ProjectBundle | undefined) {
  return useMemo(() => {
    const userNames = new Map<string, string>((bundle?.users ?? []).map((u: User) => [u.id, u.name]));
    const sourceNames = new Map<string, string>((bundle?.sourceImages ?? []).map((s) => [s.id, s.originalFileName.replace(/\.[^.]+$/, '')]));
    return { userNames, sourceNames };
  }, [bundle]);
}
