import { AGENT_META, type ActiveAgentId, type AgentConfig } from '@thumbdesk/shared';
import { ArrowLeft } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { agentsPath, Link, navigate, screenPath, useSearchParam } from '@/lib/router';
import { useRecentProjects } from '@/data/use-project';
import { Logo } from '@/components/app-bar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, ErrorState, Skeleton, SkeletonRows } from '@/components/ui/feedback';
import { StatusDot } from '@/components/ui/status';
import { AgentActivityColumn, AgentStats } from './agent-activity';
import { AgentSettingsForm } from './agent-settings-form';
import { useAgents } from './useAgents';

const LEAVE_MESSAGE = 'Bạn có thay đổi chưa lưu ở agent này. Rời đi và bỏ thay đổi?';

function AgentStatus({ agent, className }: { agent: AgentConfig; className?: string }) {
  if (agent.kind === 'code') return <StatusDot tone={agent.isReal ? 'info' : 'muted'} label={agent.isReal ? 'Code' : 'Simulated'} className={className} />;
  return <StatusDot tone={agent.isReal ? 'success' : 'muted'} label={agent.isReal ? 'Real' : 'Simulated'} className={className} />;
}

function AgentRow({ agent, isOpen, from, confirmLeave }: { agent: AgentConfig; isOpen: boolean; from: string | null; confirmLeave: () => boolean }) {
  const isTrained = agent.settings.instructions.trim() !== '' || agent.settings.examples.length > 0;
  return (
    <Link
      href={agentsPath(agent.agentId, from)}
      aria-current={isOpen ? 'page' : undefined}
      onClick={(e) => !isOpen && !confirmLeave() && e.preventDefault()}
      className={cn('block rounded px-3 py-2', isOpen ? 'bg-accent-soft' : 'hover:bg-surface-2')}
    >
      <span className={cn('block text-sm', isOpen ? 'font-medium text-accent' : 'text-text')}>{AGENT_META[agent.agentId].label}</span>
      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-text-2">
        <AgentStatus agent={agent} />
        {agent.settings.version > 0 && <span className="num text-text-3">v{agent.settings.version}</span>}
        {isTrained && <span className="text-text-3">Trained</span>}
      </span>
    </Link>
  );
}

/**
 * The AI team, one agent at a time: how it runs (real or simulated, which model), what it is
 * taught (instructions, examples, lessons) and what it has done. An exception to the scope
 * guard approved by Henry; it configures the agents, it does not add new ones.
 */
export function AgentsPage({ agentId }: { agentId: ActiveAgentId | null }) {
  const from = useSearchParam('from');
  const recent = useRecentProjects();
  const agents = useAgents();
  const backTo = from ?? recent.data?.[0]?.id ?? null;
  const isDirty = useRef(false);
  const onDirtyChange = useCallback((dirty: boolean) => {
    isDirty.current = dirty;
  }, []);
  const confirmLeave = useCallback(() => !isDirty.current || window.confirm(LEAVE_MESSAGE), []);
  const first = agents.data?.agents[0];
  const open = agents.data?.agents.find((a) => a.agentId === agentId);

  useEffect(() => {
    if (!agentId && first) navigate(agentsPath(first.agentId, from), { replace: true });
  }, [agentId, first, from]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (isDirty.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const realCount = agents.data?.agents.filter((a) => a.isReal && a.kind === 'model').length ?? 0;
  const modelCount = agents.data?.agents.filter((a) => a.kind === 'model').length ?? 0;

  return (
    <div className="flex h-full min-w-[1280px] flex-col">
      <header className="flex h-[52px] shrink-0 items-center gap-4 border-b border-border bg-surface px-4">
        <Logo />
        <span className="h-5 w-px bg-border" aria-hidden />
        <span className="text-sm font-medium">AI agents</span>
        <span className="flex-1" />
        {backTo && (
          <Link
            href={screenPath(backTo, 'resources')}
            onClick={(e) => !confirmLeave() && e.preventDefault()}
            className="flex h-8 items-center gap-1.5 rounded px-3 text-sm text-text-2 hover:bg-surface-2 hover:text-text"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            Back to project
          </Link>
        )}
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="scrollbar-thin flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-r border-border bg-surface/40 p-4" aria-label="Agents">
          <div>
            <h2 className="text-lg font-semibold">Agents</h2>
            <p className="mt-0.5 text-xs text-text-2">
              Chọn một agent để đặt chạy thật hay giả lập, chọn model, và dạy nó bằng hướng dẫn, ví dụ, bài học.
              {agents.data && ` Đang chạy thật ${realCount} trên ${modelCount} agent dùng AI.`}
            </p>
          </div>
          {agents.isLoading ? (
            <SkeletonRows rows={8} />
          ) : agents.isError ? (
            <ErrorState message={errorMessage(agents.error)} onRetry={() => void agents.refetch()} />
          ) : agents.data && agents.data.agents.length === 0 ? (
            <EmptyState text="Máy chủ chưa trả về agent nào. Bạn tải lại trang." action={<Button size="sm" variant="outline" onClick={() => void agents.refetch()}>Reload</Button>} />
          ) : (
            <ul className="space-y-1">
              {agents.data?.agents.map((a) => (
                <li key={a.agentId}>
                  <AgentRow agent={a} isOpen={a.agentId === agentId} from={from} confirmLeave={confirmLeave} />
                </li>
              ))}
            </ul>
          )}
        </aside>
        <main className="scrollbar-thin min-w-0 flex-1 overflow-y-auto px-6 pt-6">
          {agents.isError ? (
            <p className="text-sm text-text-2">Không tải được danh sách agent. Bạn bấm Retry ở cột trái.</p>
          ) : !agents.data || !open ? (
            agents.data && agentId ? <p className="text-sm text-text-2">Không có agent này. Bạn chọn một agent ở cột trái.</p> : <Skeleton className="h-40" />
          ) : (
            <div key={open.agentId} className="space-y-4">
              <div>
                <h1 className="text-xl font-semibold">{AGENT_META[open.agentId].label}</h1>
                <p className="mt-0.5 text-sm text-text-2">{AGENT_META[open.agentId].job}</p>
                <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-text-2">
                  <AgentStatus agent={open} className="font-medium text-text" />
                  <span>{open.reason}</span>
                </p>
              </div>
              <AgentStats stats={open.stats} />
              <div className="flex items-start gap-4 pb-6">
                <div className="min-w-0 flex-1">
                  {open.kind === 'code' ? (
                    <Card>
                      <p className="text-sm text-text-2">Agent này làm việc bằng code, không có model hay hướng dẫn để cài. Bạn xem các lần chạy của nó ở cột bên phải.</p>
                    </Card>
                  ) : (
                    <AgentSettingsForm overview={agents.data} agent={open} onDirtyChange={onDirtyChange} />
                  )}
                </div>
                <div className="w-[380px] shrink-0">
                  <AgentActivityColumn agent={open} />
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
