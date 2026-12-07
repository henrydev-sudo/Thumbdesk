import { AGENT_META, LESSON_AGENT_IDS, MAX_LESSONS_IN_PROMPT, type AgentState, type Lesson, type LessonAgentId, type LessonScope } from '@thumbdesk/shared';
import { Check, CheckCheck, GraduationCap, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { latestRun, useRunAgent } from '@/data/use-agent-state';
import { useAddLesson, useDecideLesson, useDecideLessons, useProjectLessons, useRetireLesson } from '@/data/use-lessons';
import { agentStatus } from './agent-card';
import { Button } from './ui/button';
import { Banner, ErrorState, SkeletonRows } from './ui/feedback';
import { Input, Segmented } from './ui/field';
import { Dot, StatusDot } from './ui/status';
import { usePriceSuffix } from './use-credits';

const SCOPE_LABEL: Record<LessonScope, string> = { channel: 'Channel', topic: 'Topic' };
const agentName = (id: LessonAgentId | null) => (id ? AGENT_META[id].label : 'All design agents');

export function LessonTags({ lesson }: { lesson: Lesson }) {
  return (
    <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-text-3">
      <span>
        {SCOPE_LABEL[lesson.scope]} · {lesson.scopeName}
      </span>
      <span>For: {agentName(lesson.agentId)}</span>
    </p>
  );
}

/** Who wrote the lesson. A lesson the coach proposed stays the AI's after the user keeps it. */
export function LessonBy({ lesson }: { lesson: Lesson }) {
  if (lesson.origin === 'user') return <StatusDot tone="neutral" label="You" className="text-[11px] text-text-2" />;
  return <StatusDot tone="accent" label={lesson.status === 'kept' ? 'AI · Coach agent, approved by you' : 'AI · Coach agent'} className="text-[11px] text-text-2" />;
}

export function lessonUsageLine(lesson: Lesson): string {
  if (lesson.usedInRuns === 0) return 'Chưa dùng lần nào';
  const decided = lesson.keptProposals + lesson.discardedProposals;
  return `Đã dùng trong ${lesson.usedInRuns} lần agent chạy${decided > 0 ? ` · bạn giữ ${lesson.keptProposals} trên ${decided} đề xuất có bài học này` : ''}`;
}

function AddLesson({ projectId, scopes }: { projectId: string; scopes: Array<{ scope: LessonScope; name: string }> }) {
  const add = useAddLesson(projectId);
  const [text, setText] = useState('');
  const [scope, setScope] = useState<LessonScope>('channel');
  const [agentId, setAgentId] = useState<LessonAgentId | ''>('');
  const chosen = scopes.some((s) => s.scope === scope) ? scope : 'channel';
  const save = () => {
    if (text.trim().length < 8) return;
    add.mutate({ scope: chosen, agentId: agentId || null, text: text.trim() }, { onSuccess: () => setText('') });
  };
  return (
    <div className="rounded border border-border bg-bg/40 p-2.5">
      <label htmlFor={`lesson-text-${projectId}`} className="mb-1 block text-xs font-medium text-text-2">
        Write a lesson <span className="font-normal text-text-3">· một câu, nói rõ việc AI cần làm hoặc tránh</span>
      </label>
      <Input
        id={`lesson-text-${projectId}`}
        value={text}
        maxLength={240}
        placeholder="Ví dụ: Chữ luôn nằm bên trái, không che mặt người"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && save()}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {scopes.length > 1 && <Segmented ariaLabel="Lesson is for" value={chosen} onChange={setScope} options={scopes.map((s) => ({ value: s.scope, label: `${SCOPE_LABEL[s.scope]} · ${s.name.slice(0, 18)}` }))} />}
        <select aria-label="Agent the lesson is for" className="h-8 rounded border border-border-strong bg-surface-2 px-2 text-xs" value={agentId} onChange={(e) => setAgentId(e.target.value as LessonAgentId | '')}>
          <option value="">All design agents</option>
          {LESSON_AGENT_IDS.map((id) => (
            <option key={id} value={id}>
              {AGENT_META[id].label}
            </option>
          ))}
        </select>
        <Button size="sm" variant="outline" className="ml-auto" onClick={save} disabled={text.trim().length < 8 || add.isPending}>
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Add lesson
        </Button>
      </div>
      {add.isError && <p className="mt-1.5 text-xs text-danger">{errorMessage(add.error)}</p>}
    </div>
  );
}

/**
 * The coach's proposals, waiting for the user. Each one can be kept or discarded on its own, or
 * several at once: the ones ticked, or all of them. Either way the API logs one decision per
 * lesson. Cards are neutral with an accent marker, so they never read as primary buttons.
 */
function WaitingLessons({ projectId, proposed, emptyText }: { projectId: string; proposed: Lesson[]; emptyText: string }) {
  const decide = useDecideLesson(projectId);
  const decideMany = useDecideLessons(projectId);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  // Lessons decided elsewhere (another tab, another project) drop out of the selection.
  const selected = proposed.filter((l) => ticked.has(l.id)).map((l) => l.id);
  const isPending = decide.isPending || decideMany.isPending;
  const error = decideMany.error ?? decide.error;
  const isAllTicked = proposed.length > 0 && selected.length === proposed.length;

  const toggle = (id: string) =>
    setTicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const decideIds = (ids: string[], decision: 'kept' | 'discarded') => decideMany.mutate({ ids, decision }, { onSuccess: () => setTicked(new Set()) });

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-h-7 flex-wrap items-center gap-2">
        {proposed.length > 1 && (
          <input
            type="checkbox"
            className="h-4 w-4 shrink-0 accent-[#E040C8]"
            aria-label={isAllTicked ? 'Clear the selection' : `Select all ${proposed.length} lessons`}
            checked={isAllTicked}
            ref={(el) => {
              if (el) el.indeterminate = selected.length > 0 && !isAllTicked;
            }}
            disabled={isPending}
            onChange={() => setTicked(isAllTicked ? new Set() : new Set(proposed.map((l) => l.id)))}
          />
        )}
        <h3 className="text-xs font-medium text-text-2">
          Waiting for you <span className="num font-normal text-text-3">{proposed.length}</span>
          {selected.length > 0 && <span className="font-normal text-text-3"> · {selected.length} selected</span>}
        </h3>
        <span className="flex-1" />
        {selected.length > 0 ? (
          <>
            <Button size="sm" variant="ghost" onClick={() => decideIds(selected, 'discarded')} disabled={isPending}>
              Discard {selected.length} selected
            </Button>
            <Button size="sm" variant="outline" onClick={() => decideIds(selected, 'kept')} disabled={isPending}>
              <Check className="h-3.5 w-3.5" aria-hidden />
              Keep {selected.length} selected
            </Button>
          </>
        ) : (
          proposed.length > 1 && (
            <Button size="sm" variant="outline" onClick={() => decideIds(proposed.map((l) => l.id), 'kept')} disabled={isPending} title="Giữ mọi bài học đang chờ. Mỗi bài vẫn được ghi riêng vào lịch sử.">
              <CheckCheck className="h-3.5 w-3.5" aria-hidden />
              Keep all {proposed.length}
            </Button>
          )
        )}
      </div>
      {error && (
        <Banner tone="danger" action={<Button size="sm" variant="outline" onClick={() => { decide.reset(); decideMany.reset(); }}>Dismiss</Button>}>
          {errorMessage(error)}
        </Banner>
      )}
      {proposed.length === 0 ? (
        <p className="rounded border border-dashed border-border px-3 py-2.5 text-xs text-text-2">{emptyText}</p>
      ) : (
        <ul className="space-y-2" aria-label="Lessons waiting for your decision">
          {proposed.map((l) => {
            const isTicked = ticked.has(l.id);
            return (
              <li key={l.id} className={cn('flex gap-2.5 rounded border border-l-2 p-2.5', isTicked ? 'border-border-strong bg-surface-2' : 'border-border bg-surface-2/40', 'border-l-accent')}>
                <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[#E040C8]" aria-label={`Select lesson: ${l.text}`} checked={isTicked} disabled={isPending} onChange={() => toggle(l.id)} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm">{l.text}</p>
                  {l.evidence && <p className="mt-1 text-xs text-text-2">Vì: {l.evidence}</p>}
                  <LessonTags lesson={l} />
                  <div className="mt-2 flex items-center gap-2">
                    <LessonBy lesson={l} />
                    <span className="flex-1" />
                    <Button size="sm" variant="ghost" onClick={() => decide.mutate({ id: l.id, decision: 'discarded' })} disabled={isPending}>
                      Discard
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => decide.mutate({ id: l.id, decision: 'kept' })} disabled={isPending}>
                      Keep lesson
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * The learning loop, in one panel: what the coach proposes after a thumbnail, the user's
 * Keep or Discard, the lessons in use for this channel and topic, and a field to write one.
 * `withCoach` adds the coach's status and its Run button (the Export screen).
 */
export function LessonsPanel({ projectId, state, isBusy, withCoach, id, className }: { projectId: string; state: AgentState | undefined; isBusy: boolean; withCoach?: boolean; id?: string; className?: string }) {
  const coachPrice = usePriceSuffix(['coach']);
  const lessons = useProjectLessons(projectId);
  const retire = useRetireLesson(projectId);
  const runAgent = useRunAgent(projectId);
  const coach = latestRun(state, 'coach');
  const status = agentStatus(coach, state?.runningAgentId === 'coach');
  const data = lessons.data;
  const tone = status === 'working' ? 'accent' : status === 'failed' ? 'danger' : status === 'done' ? 'success' : 'muted';
  const statusLabel = status === 'working' ? 'Coach agent is reading this thumbnail' : status === 'failed' ? 'Coach agent failed' : status === 'done' ? 'Coach agent done' : 'Coach agent ready';

  return (
    <section id={id} tabIndex={id ? -1 : undefined} className={cn('scroll-mt-4 rounded-card border border-border bg-surface p-4 outline-none', className)} aria-label="Lessons for next time">
      <header className="mb-3 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <GraduationCap className="h-4 w-4 text-text-2" aria-hidden />
            Lessons for next time
            {data && <span className="num text-sm font-normal text-text-2">{data.inUse.length} in use</span>}
          </h2>
          <p className="mt-0.5 text-xs text-text-2">
            Sau mỗi thumbnail, Coach agent đọc lại bạn đã giữ gì, bỏ gì, sửa tay chỗ nào và tiêu chí nào còn yếu, rồi đề xuất bài học. Bài học bạn giữ được đội AI đọc khi làm thumbnail sau của kênh và chủ đề này.
          </p>
        </div>
        {withCoach && (
          <Button size="sm" variant="outline" onClick={() => runAgent.mutate({ agentId: 'coach' })} disabled={isBusy || runAgent.isPending} title="Coach agent đọc lại hồ sơ của thumbnail này">
            <GraduationCap className="h-3.5 w-3.5" aria-hidden />
            {coach ? 'Learn again' : 'Learn from this thumbnail'}
            {coachPrice}
          </Button>
        )}
      </header>

      {withCoach && (coach || status === 'working') && (
        <p className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-text-2">
          <StatusDot tone={tone} label={statusLabel} isPulsing={status === 'working'} />
          {status !== 'working' && <span>{status === 'failed' ? coach?.errorMessage : coach?.resultNote}</span>}
        </p>
      )}
      {runAgent.isError && (
        <Banner tone="danger" className="mb-3">
          {errorMessage(runAgent.error)}
        </Banner>
      )}
      {retire.isError && (
        <Banner tone="danger" className="mb-3">
          {errorMessage(retire.error)}
        </Banner>
      )}

      {lessons.isLoading ? (
        <SkeletonRows rows={2} />
      ) : lessons.isError ? (
        <ErrorState message={errorMessage(lessons.error)} onRetry={() => void lessons.refetch()} />
      ) : data ? (
        <div className={cn('grid gap-4', withCoach && 'grid-cols-2')}>
          <WaitingLessons
            projectId={projectId}
            proposed={data.proposed}
            emptyText={
              withCoach
                ? 'Chưa có bài học nào chờ duyệt. Coach agent tự chạy sau khi bạn xuất file; bạn cũng bấm Learn from this thumbnail được.'
                : 'Chưa có bài học nào chờ duyệt. Coach agent đề xuất bài học sau khi bạn xuất file ở bước Export.'
            }
          />

          <div className="min-w-0 space-y-2">
            <h3 className="text-xs font-medium text-text-2">
              In use <span className="num font-normal text-text-3">{data.inUse.length}</span>
            </h3>
            {data.inUse.length === 0 ? (
              <p className="rounded border border-dashed border-border px-3 py-2.5 text-xs text-text-2">Chưa có bài học nào đang dùng cho kênh và chủ đề này. Bạn giữ một bài học AI đề xuất, hoặc tự viết bên dưới.</p>
            ) : (
              <ul className="space-y-1.5">
                {data.inUse.map((l) => (
                  <li key={l.id} className="group flex items-start gap-2 rounded border border-border p-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm">{l.text}</p>
                      <LessonTags lesson={l} />
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-text-3">
                        <LessonBy lesson={l} />
                        <span>{lessonUsageLine(l)}</span>
                      </p>
                    </div>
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
                  </li>
                ))}
              </ul>
            )}
            {data.inUse.length > MAX_LESSONS_IN_PROMPT && (
              <p className="flex items-start gap-1.5 text-[11px] text-text-2">
                <Dot tone="warning" className="mt-1" />
                Mỗi agent đọc tối đa {MAX_LESSONS_IN_PROMPT} bài học mới nhất. Bạn bỏ bớt bài học cũ để các bài quan trọng luôn được đọc.
              </p>
            )}
            <AddLesson projectId={projectId} scopes={data.scopes} />
          </div>
        </div>
      ) : null}
    </section>
  );
}
