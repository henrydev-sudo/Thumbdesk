import { AGENT_META, type AgentId, type AgentRun } from '@thumbdesk/shared';
import { Loader2, Play, RotateCcw } from 'lucide-react';
import { StopAgentsButton } from './stop-agents-button';
import { cn } from '@/lib/cn';
import { Button } from './ui/button';
import { StatusDot, type Tone } from './ui/status';

export type AgentStatus = 'ready' | 'working' | 'done' | 'failed' | 'waiting';

export const AGENT_STATUS: Record<AgentStatus, { label: string; tone: Tone }> = {
  ready: { label: 'Ready', tone: 'muted' },
  waiting: { label: 'Waiting', tone: 'muted' },
  working: { label: 'Working', tone: 'accent' },
  done: { label: 'Done', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
};

export function agentStatus(run: AgentRun | undefined, isRunning: boolean): AgentStatus {
  if (isRunning || run?.status === 'running') return 'working';
  if (!run) return 'ready';
  if (run.status === 'failed') return 'failed';
  if (run.status === 'done') return 'done';
  return 'ready';
}

/** One agent: status, one line of job or result, and a Run button. */
export function AgentCard({
  agentId,
  run,
  status,
  onRun,
  canRun,
  runLabel,
  compact,
  disabledReason,
  note,
}: {
  agentId: AgentId;
  run: AgentRun | undefined;
  status: AgentStatus;
  onRun?: () => void;
  canRun: boolean;
  runLabel?: string;
  compact?: boolean;
  disabledReason?: string;
  /** One more line under the job, such as why the agent will run again. */
  note?: string;
}) {
  const meta = AGENT_META[agentId];
  const { label, tone } = AGENT_STATUS[status];
  const line = status === 'failed' ? (run?.errorMessage ?? 'Agent lỗi.') : status === 'done' && run?.resultNote ? run.resultNote : meta.job;
  const hasRun = status === 'done' || status === 'failed';
  return (
    <article
      className={cn(
        'rounded border bg-surface px-3 py-2.5',
        status === 'working' ? 'border-accent/60' : status === 'failed' ? 'border-danger/50' : 'border-border',
        compact && 'py-2',
      )}
      aria-busy={status === 'working'}
    >
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{meta.label}</h3>
        <StatusDot tone={tone} label={label} isPulsing={status === 'working'} />
      </div>
      <p className={cn('mt-1 text-xs', status === 'failed' ? 'text-danger' : 'text-text-2', compact && 'line-clamp-2')}>{line}</p>
      {note && status !== 'working' && <p className="mt-1 text-[11px] text-warning">{note}</p>}
      {onRun && (
        <div className="mt-2 flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={onRun} disabled={!canRun || status === 'working'} title={!canRun ? disabledReason : undefined}>
            {status === 'working' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : hasRun ? <RotateCcw className="h-3.5 w-3.5" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
            {status === 'working' ? 'Working' : (runLabel ?? (hasRun ? 'Run again' : 'Run'))}
          </Button>
          {status === 'working' && run?.status === 'running' && <StopAgentsButton projectId={run.projectId} />}
          {!canRun && disabledReason && status !== 'working' && !compact && <span className="truncate text-xs text-text-3">{disabledReason}</span>}
        </div>
      )}
    </article>
  );
}
