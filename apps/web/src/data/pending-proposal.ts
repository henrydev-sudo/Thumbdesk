import type { AgentId, AgentRun, AgentState, PhotoEdit, Proposal } from '@thumbdesk/shared';

export type PendingProposal = { kind: 'run' | 'team'; id: string; agentId: AgentId | null; proposal: Proposal };
export type FailedRun = { kind: 'run' | 'team'; agentId: AgentId | null; message: string; retry: { agentId: AgentId; photoEdit?: PhotoEdit } | { team: 'design' } };

const byFinished = (a: AgentRun, b: AgentRun) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? '');

/** The proposal waiting for Keep or Discard on this option, if any. A team proposal wins. */
export function pendingProposal(state: AgentState | undefined, optionId: string | undefined): PendingProposal | null {
  if (!state || !optionId) return null;
  const team = state.activeTeamRun;
  if (team && team.status === 'done' && !team.decision && team.proposal?.patch && team.proposal.optionId === optionId) {
    return { kind: 'team', id: team.id, agentId: null, proposal: team.proposal };
  }
  const run = state.latest
    .filter((r) => r.status === 'done' && !r.decision && !r.teamRunId && r.proposal?.patch && r.proposal.optionId === optionId)
    .sort(byFinished)[0];
  return run?.proposal ? { kind: 'run', id: run.id, agentId: run.agentId, proposal: run.proposal } : null;
}

/** The newest failed agent work, shown in the proposal card with its reason and a retry. */
export function failedWork(state: AgentState | undefined, agentIds: readonly AgentId[]): FailedRun | null {
  if (!state) return null;
  const team = state.activeTeamRun;
  if (team && team.status === 'failed' && (team.team === 'design' || team.team === 'fix')) {
    return { kind: 'team', agentId: team.currentAgentId, message: team.errorMessage ?? 'Cả đội dừng vì một agent lỗi.', retry: { team: 'design' } };
  }
  const newest = state.latest.filter((r) => agentIds.includes(r.agentId) && !r.teamRunId).sort(byFinished)[0];
  if (newest?.status === 'failed') return { kind: 'run', agentId: newest.agentId, message: newest.errorMessage ?? 'Agent lỗi.', retry: { agentId: newest.agentId, ...(newest.photoEdit ? { photoEdit: newest.photoEdit } : {}) } };
  return null;
}

/** The newest agent run on this option that finished without proposing a change, with its reason (docs/08 #8). */
export function unchangedWork(state: AgentState | undefined, optionId: string | undefined, agentIds: readonly AgentId[]): { agentId: AgentId; note: string } | null {
  if (!state || !optionId) return null;
  const newest = state.latest.filter((r) => agentIds.includes(r.agentId) && !r.teamRunId).sort(byFinished)[0];
  if (!newest || newest.status !== 'done' || newest.decision || newest.proposal?.patch || newest.proposal?.optionId !== optionId) return null;
  return { agentId: newest.agentId, note: newest.proposal.note || newest.resultNote || 'Agent không đề xuất thay đổi nào.' };
}
