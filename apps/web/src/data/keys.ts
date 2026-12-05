/** Every query of a project starts with ['p', projectId] so one call refreshes them all. */
export const keys = {
  projects: ['projects'] as const,
  channels: ['channels'] as const,
  standards: ['standards'] as const,
  standard: (standardId: string) => ['standards', standardId] as const,
  standardAnalysis: (standardId: string) => ['standards', standardId, 'analysis'] as const,
  project: (projectId: string) => ['p', projectId, 'bundle'] as const,
  projectAll: (projectId: string) => ['p', projectId] as const,
  agentState: (projectId: string) => ['p', projectId, 'agent-state'] as const,
  option: (projectId: string, optionId: string) => ['p', projectId, 'option', optionId] as const,
  optionEvents: (projectId: string, optionId: string) => ['p', projectId, 'option-events', optionId] as const,
  evaluations: (projectId: string) => ['p', projectId, 'evaluations'] as const,
  abTest: (projectId: string) => ['p', projectId, 'ab-test'] as const,
  latestExport: (projectId: string) => ['p', projectId, 'export'] as const,
  humanWork: (projectId: string) => ['p', projectId, 'human-work'] as const,
  projectEvents: (projectId: string) => ['p', projectId, 'events'] as const,
  lessons: (projectId: string) => ['p', projectId, 'lessons'] as const,
};
