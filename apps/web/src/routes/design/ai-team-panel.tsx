import { AGENT_META, PROPOSAL_AGENT_IDS, type AgentState, type DesignDocument, type Layer, type ProposalAgentId } from '@thumbdesk/shared';
import { Loader2, Play, Send, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { latestRun, useRunAgent, useRunTeam } from '@/data/use-agent-state';
import { agentStatus } from '@/components/agent-card';
import { Button } from '@/components/ui/button';
import { Banner } from '@/components/ui/feedback';
import { StatusDot } from '@/components/ui/status';
import { failedWork, pendingProposal } from '@/data/pending-proposal';
import { ProposalCard } from '@/components/proposal-card';
import { StopAgentsButton } from '@/components/stop-agents-button';
import { useChat } from './useDesignEditor';

const CHIPS = ['Bigger face', 'New wording', 'Make it brighter', 'Swap sides'];
/** Requests that fit the kind of layer the user has selected; they are sent as being about that layer. */
const LAYER_CHIPS: Record<Layer['kind'], string[]> = {
  text: ['Shorter, stronger wording', 'Make this text bigger', 'Another text color', 'Move it off the face'],
  image: ['Make this bigger', 'Move it to the other side', 'Make it stand out from the background', 'Clearer expression'],
  shape: ['Move this to a better spot', 'Make it easier to see'],
  paint: CHIPS,
  adjustment: ['Stronger contrast', 'Warmer colors', 'Darker background'],
  group: CHIPS,
};
const SHORT: Record<ProposalAgentId, string> = { idea: 'Idea', layout: 'Layout', text: 'Text', retouch: 'Retouch', color: 'Color', critic: 'Critic' };

export function AiTeamPanel({
  projectId,
  optionId,
  document: doc,
  version,
  state,
  isWorking,
  hasUnsavedEdits,
  selected,
}: {
  projectId: string;
  optionId: string;
  document: DesignDocument;
  version: number;
  state: AgentState | undefined;
  isWorking: boolean;
  hasUnsavedEdits: boolean;
  /** The layer selected on the canvas: quick requests and chat messages are about it. */
  selected: Layer | undefined;
}) {
  const runAgent = useRunAgent(projectId);
  const runTeam = useRunTeam(projectId);
  const chat = useChat(projectId);
  const [message, setMessage] = useState('');

  const pending = pendingProposal(state, optionId);
  const failed = pending ? null : failedWork(state, PROPOSAL_AGENT_IDS);
  const team = state?.activeTeamRun;
  const isBusy = isWorking || runAgent.isPending || runTeam.isPending || chat.isPending;
  const blockReason = hasUnsavedEdits ? 'Đang lưu thao tác của bạn' : pending ? 'Giữ hoặc bỏ đề xuất trước' : null;
  const canStart = !isBusy && !blockReason;
  const runningLabel = state?.runningAgentId ? AGENT_META[state.runningAgentId].label : null;

  const run = (agentId: ProposalAgentId) => runAgent.mutate({ agentId, optionId, input: agentId === 'critic' ? { mode: 'check' } : undefined });
  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    chat.mutate({ message: trimmed, optionId, layerId: selected?.id }, { onSuccess: () => setMessage('') });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(message);
  };
  const startError = runAgent.error ?? runTeam.error ?? chat.error;

  return (
    <aside className="scrollbar-thin flex w-[348px] shrink-0 flex-col gap-3 overflow-y-auto border-l border-border bg-surface p-4" aria-label="AI team">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">AI team</h2>
        <Button size="sm" variant="outline" onClick={() => runTeam.mutate({ team: 'design', optionId })} disabled={!canStart} title={blockReason ?? undefined}>
          {team?.status === 'running' && team.team === 'design' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Users className="h-3.5 w-3.5" aria-hidden />}
          Run the whole team
        </Button>
      </div>

      <ul className="grid grid-cols-2 gap-1.5" aria-label="Agents">
        {PROPOSAL_AGENT_IDS.map((id) => {
          const r = latestRun(state, id);
          const status = agentStatus(r, state?.runningAgentId === id);
          const shown = status === 'failed' ? { tone: 'danger' as const, label: 'Failed' } : status === 'working' ? { tone: 'accent' as const, label: 'Working' } : status === 'done' ? { tone: 'success' as const, label: 'Done' } : { tone: 'muted' as const, label: 'Ready' };
          return (
            <li key={id} className={cn('flex items-center gap-2 rounded border px-2 py-1.5', status === 'working' ? 'border-accent/60' : 'border-border')} title={AGENT_META[id].job}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{SHORT[id]}</p>
                <StatusDot tone={shown.tone} label={shown.label} isPulsing={status === 'working'} className="text-[11px] text-text-2" />
              </div>
              <Button size="icon-sm" variant="ghost" aria-label={`Run ${AGENT_META[id].label}`} onClick={() => run(id)} disabled={!canStart}>
                {status === 'working' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
              </Button>
            </li>
          );
        })}
      </ul>

      <section className="rounded-card border border-border bg-bg/40 p-3" aria-live="polite" aria-label="Proposal">
        {pending ? (
          <ProposalCard projectId={projectId} pending={pending} document={doc} version={version} />
        ) : isWorking ? (
          <div className="space-y-2">
            <p className="flex items-center gap-2 text-xs text-text-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" aria-hidden />
              {team?.status === 'running' && team.currentAgentId ? `${AGENT_META[team.currentAgentId].label} đang làm (cả đội: ${team.runIds.length}/4)…` : `${runningLabel ?? 'Agent'} đang làm việc trên canvas…`}
            </p>
            <StopAgentsButton projectId={projectId} />
          </div>
        ) : failed ? (
          <div className="space-y-2">
            <p className="text-sm font-medium text-danger">{failed.agentId ? AGENT_META[failed.agentId].label : 'AI team'} · Failed</p>
            <p className="text-xs text-text-2">{failed.message}</p>
            <Button
              size="sm"
              variant="outline"
              disabled={!canStart}
              onClick={() => ('team' in failed.retry ? runTeam.mutate({ team: 'design', optionId }) : run(failed.retry.agentId as ProposalAgentId))}
            >
              Try again
            </Button>
          </div>
        ) : (
          <p className="text-xs text-text-2">Chạy một agent hoặc cả đội. Kết quả hiện ở đây để bạn giữ hoặc bỏ.</p>
        )}
      </section>

      {startError && <Banner tone="danger">{errorMessage(startError)}</Banner>}

      <div className="mt-auto space-y-2">
        {selected ? (
          <StatusDot tone="accent" className="text-xs text-text-2" label={`Asking about · ${selected.name}`} />
        ) : (
          <p className="text-[11px] text-text-3">Chọn một layer trên ảnh để yêu cầu của bạn nói về đúng layer đó.</p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {(selected ? LAYER_CHIPS[selected.kind] : CHIPS).map((chip) => (
            <button key={chip} type="button" className="h-7 rounded border border-border bg-surface-2 px-2.5 text-xs text-text-2 hover:text-text disabled:text-text-3" disabled={!canStart} onClick={() => send(chip)}>
              {chip}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="space-y-2">
          <label htmlFor="team-message" className="sr-only">
            Tell the team what to change
          </label>
          <textarea
            id="team-message"
            rows={2}
            maxLength={500}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send(message);
              }
            }}
            placeholder={selected ? `Tell the team what to change in ${selected.name}` : 'Tell the team what to change'}
            className="w-full resize-none rounded border border-border-strong bg-surface-2 px-3 py-2 text-sm placeholder:text-text-3"
          />
          <Button type="submit" size="md" variant="outline" className="w-full" disabled={!canStart || message.trim() === ''} title={blockReason ?? undefined}>
            <Send className="h-3.5 w-3.5" aria-hidden />
            Send to the team
          </Button>
          {blockReason && !isBusy && <p className="text-[11px] text-text-3">{blockReason}.</p>}
        </form>
      </div>
    </aside>
  );
}
