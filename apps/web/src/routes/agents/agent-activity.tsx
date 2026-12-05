import type { AgentActivity, AgentConfig } from '@thumbdesk/shared';
import { Trash2 } from 'lucide-react';
import { errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { Link, screenPath } from '@/lib/router';
import { LessonBy, LessonTags, lessonUsageLine } from '@/components/lessons-panel';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Banner, ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { StatusDot, type Tone } from '@/components/ui/status';
import { useAgentActivity, useDecideAgentLesson, useRetireAgentLesson } from './useAgents';

type Run = AgentActivity['recentRuns'][number];

function runStatus(run: Run): { tone: Tone; label: string } {
  if (run.status === 'running') return { tone: 'accent', label: 'Running' };
  if (run.status === 'failed') return { tone: 'danger', label: 'Failed' };
  if (run.decision === 'kept') return { tone: 'success', label: 'Kept' };
  if (run.decision === 'discarded') return { tone: 'muted', label: 'Discarded' };
  if (run.proposalLabel) return { tone: 'warning', label: 'Waiting for you' };
  return { tone: 'info', label: 'Done' };
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="min-w-0 flex-1 rounded border border-border px-3 py-2">
      <p className="text-[11px] text-text-3">{label}</p>
      <p className="num truncate text-sm font-semibold">{value}</p>
    </div>
  );
}

/** Runs, kept, discarded, failed and the last run, from every project. */
export function AgentStats({ stats }: { stats: AgentConfig['stats'] }) {
  return (
    <div className="flex gap-2" aria-label="Numbers">
      <Stat label="Runs" value={stats.runs} />
      <Stat label="Kept" value={stats.kept} />
      <Stat label="Discarded" value={stats.discarded} />
      <Stat label="Failed" value={stats.failed} />
      <Stat label="Last run" value={stats.lastRunAt ? formatDateTime(stats.lastRunAt) : '—'} />
    </div>
  );
}

function Lessons({ agent, activity }: { agent: AgentConfig; activity: AgentActivity }) {
  const decide = useDecideAgentLesson(agent.agentId);
  const retire = useRetireAgentLesson(agent.agentId);
  const waiting = activity.lessons.filter((l) => l.status === 'proposed');
  const inUse = activity.lessons.filter((l) => l.status === 'kept');
  return (
    <Card>
      <CardHeader
        title={
          <>
            Lessons it reads <span className="num text-sm font-normal text-text-2">{inUse.length} in use</span>
          </>
        }
        hint="Bài học gắn với một kênh hoặc một chủ đề, agent chỉ đọc khi làm thumbnail của kênh hay chủ đề đó. Coach agent đề xuất sau mỗi thumbnail; bạn tự viết bài học ở bước Resources của dự án."
      />
      {(decide.isError || retire.isError) && (
        <Banner tone="danger" className="mb-2">
          {errorMessage(decide.error ?? retire.error)}
        </Banner>
      )}
      {activity.lessons.length === 0 ? (
        <p className="rounded border border-dashed border-border px-3 py-2.5 text-xs text-text-2">Chưa có bài học nào cho agent này. Bạn giữ bài học Coach agent đề xuất ở bước Export, hoặc tự viết ở bước Resources.</p>
      ) : (
        <ul className="space-y-1.5">
          {[...waiting, ...inUse].map((l) => (
            <li key={l.id} className={l.status === 'proposed' ? 'rounded border border-accent/40 bg-accent-soft/40 p-2.5' : 'flex items-start gap-2 rounded border border-border p-2.5'}>
              <div className="min-w-0 flex-1">
                <p className="text-sm">{l.text}</p>
                {l.status === 'proposed' && l.evidence && <p className="mt-1 text-xs text-text-2">Vì: {l.evidence}</p>}
                <LessonTags lesson={l} />
                <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-text-3">
                  <LessonBy lesson={l} />
                  {l.status === 'kept' && <span>{lessonUsageLine(l)}</span>}
                </p>
                {l.status === 'proposed' && (
                  <div className="mt-2 flex justify-end gap-2">
                    <Button size="sm" variant="ghost" disabled={decide.isPending} onClick={() => decide.mutate({ id: l.id, decision: 'discarded' })}>
                      Discard
                    </Button>
                    <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ id: l.id, decision: 'kept' })}>
                      Keep lesson
                    </Button>
                  </div>
                )}
              </div>
              {l.status === 'kept' && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Retire lesson: ${l.text}`}
                  title="Thôi dùng bài học này"
                  disabled={retire.isPending}
                  onClick={() => window.confirm('Thôi dùng bài học này? Đội AI sẽ không đọc nó nữa. Các lần chạy cũ vẫn ghi đã dùng nó.') && retire.mutate(l.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function RecentRuns({ activity, totalRuns }: { activity: AgentActivity; totalRuns: number }) {
  const runs = activity.recentRuns;
  return (
    <Card>
      <CardHeader title="Recent runs" hint="Đề xuất của agent và việc bạn giữ hay bỏ, kèm version cài đặt lúc chạy, để so trước và sau khi dạy." />
      {runs.length === 0 ? (
        <p className="rounded border border-dashed border-border px-3 py-2.5 text-xs text-text-2">Agent này chưa chạy lần nào. Bạn mở một dự án và chạy agent từ thẻ AI team.</p>
      ) : (
        <>
          <ul className="divide-y divide-border">
            {runs.map((r) => {
              const status = runStatus(r);
              return (
                <li key={r.id} className="py-2">
                  <div className="flex items-center gap-2 text-xs">
                    <StatusDot tone={status.tone} label={status.label} className="shrink-0" />
                    <span className="num shrink-0 text-text-3">{r.settingsVersion === null ? 'v—' : `v${r.settingsVersion}`}</span>
                    <span className="flex-1" />
                    <span className="shrink-0 text-text-3">{r.startedAt ? formatDateTime(r.startedAt) : ''}</span>
                  </div>
                  {(r.proposalLabel ?? r.note) && <p className="mt-0.5 line-clamp-2 text-sm">{r.proposalLabel ?? r.note}</p>}
                  <Link href={screenPath(r.projectId, 'design')} className="text-xs text-text-2 underline-offset-2 hover:text-text hover:underline">
                    {r.projectName}
                  </Link>
                </li>
              );
            })}
          </ul>
          {totalRuns > runs.length && <p className="mt-2 text-[11px] text-text-3">Đang hiện {runs.length} lần chạy gần nhất trên tổng {totalRuns}.</p>}
        </>
      )}
    </Card>
  );
}

function Versions({ activity }: { activity: AgentActivity }) {
  if (activity.versions.length === 0) return null;
  return (
    <Card>
      <CardHeader title="Saved versions" hint="Mỗi lần lưu là một version mới; version cũ được giữ nguyên." />
      <ul className="space-y-1 text-xs">
        {activity.versions.map((v) => (
          <li key={v.version} className="flex items-center gap-2">
            <span className="num w-8 font-medium">v{v.version}</span>
            <span className="text-text-2">{v.mode === 'auto' ? 'Auto' : v.mode === 'real' ? 'Real' : 'Simulated'}</span>
            <span className="flex-1" />
            <span className="text-text-3">
              {formatDateTime(v.updatedAt)} · {v.updatedByName}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** What the agent has done and what it reads: lessons, recent runs, saved versions. */
export function AgentActivityColumn({ agent }: { agent: AgentConfig }) {
  const activity = useAgentActivity(agent.agentId);
  if (activity.isLoading) {
    return (
      <Card>
        <SkeletonRows rows={5} />
      </Card>
    );
  }
  if (activity.isError || !activity.data) {
    return (
      <Card>
        <ErrorState message={activity.isError ? errorMessage(activity.error) : 'Không tải được hoạt động của agent.'} onRetry={() => void activity.refetch()} />
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      {agent.readsLessons && <Lessons agent={agent} activity={activity.data} />}
      <RecentRuns activity={activity.data} totalRuns={agent.stats.runs} />
      <Versions activity={activity.data} />
    </div>
  );
}
