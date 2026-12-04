import { APPROVAL_THRESHOLD, isCriterionGood, type AgentId, type Benchmark, type ProjectBundle } from '@thumbdesk/shared';
import { ArrowLeft, ArrowRight, CheckCircle2, Wand2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { navigate, screenPath } from '@/lib/router';
import { DocumentView } from '@/canvas/document-view';
import { pendingProposal } from '@/data/pending-proposal';
import { latestRun, useAgentState, useRunAgent, useRunTeam } from '@/data/use-agent-state';
import { selectedOption } from '@/data/use-project';
import { AgentCard, agentStatus } from '@/components/agent-card';
import { ProposalCard } from '@/components/proposal-card';
import { Button } from '@/components/ui/button';
import { Banner, EmptyState } from '@/components/ui/feedback';
import { useSelectOption } from '@/data/use-project-actions';
import { AbTestCard } from './ab-test-card';
import { BenchmarkTable } from './benchmark-table';
import { ScoreCard } from './score-card';
import { useApprove, useScore } from './useEvaluate';
import { useEvaluations } from '@/data/use-evaluations';
import { YoutubePreview } from './youtube-preview';

const STRIP: AgentId[] = ['critic', 'text', 'color', 'research', 'test'];

/** Mean score per criterion over the reference pictures that have one. */
function averageByCriterion(list: Benchmark[]): Map<string, number> {
  const sums = new Map<string, { total: number; n: number }>();
  for (const b of list) {
    for (const c of b.criteria ?? []) {
      const entry = sums.get(c.id) ?? { total: 0, n: 0 };
      sums.set(c.id, { total: entry.total + c.score, n: entry.n + 1 });
    }
  }
  return new Map([...sums].map(([id, { total, n }]) => [id, total / n]));
}

export function EvaluatePage({ bundle }: { bundle: ProjectBundle }) {
  const projectId = bundle.project.id;
  const option = selectedOption(bundle);
  const agentState = useAgentState(projectId);
  const evaluations = useEvaluations(projectId);
  const score = useScore(projectId);
  const approve = useApprove(projectId);
  const runAgent = useRunAgent(projectId);
  const runTeam = useRunTeam(projectId);
  const select = useSelectOption(projectId);
  const autoScored = useRef(new Set<string>());

  const state = agentState.data;
  const pending = pendingProposal(state, option?.id);
  const isBusy = agentState.isWorking || score.isPending || runAgent.isPending || runTeam.isPending || select.isPending;
  const canAct = !isBusy && !pending;
  // Reference pictures scored on the current topic version; older rows when there is no topic.
  const comparable = bundle.standard ? bundle.benchmarks.filter((b) => b.standardVersionId === bundle.standard?.versionId) : bundle.benchmarks;
  const referenceAverages = averageByCriterion(comparable);
  const current = evaluations.data?.find((e) => e.optionId === option?.id);
  const evaluation = current?.evaluation ?? null;
  const isCurrent = Boolean(current?.isCurrent);
  const total = isCurrent ? (evaluation?.total ?? null) : null;
  const isPass = total !== null && total >= APPROVAL_THRESHOLD;
  const isApproved = Boolean(option && bundle.project.approvedOptionId === option.id && bundle.project.approvedDocumentVersion === option.documentVersion && bundle.project.approvedAt);
  const fixable = evaluation && isCurrent ? evaluation.criteria.filter((c) => c.fixAgent && !isCriterionGood(c)) : [];

  // Score each option once when it has no score for its current version: the selected one first,
  // then the others, so the option buttons and the A/B test can compare scores.
  useEffect(() => {
    if (!option || !evaluations.data || isBusy || pending) return;
    const queue = [option, ...bundle.options.filter((o) => o.id !== option.id)];
    const next = queue.find((o) => {
      const key = `${o.id}:${o.documentVersion}`;
      return !evaluations.data.find((e) => e.optionId === o.id)?.isCurrent && !autoScored.current.has(key);
    });
    if (!next) return;
    autoScored.current.add(`${next.id}:${next.documentVersion}`);
    score.mutate(next.id);
  }, [option, bundle.options, evaluations.data, isBusy, pending, score]);

  if (!option) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <EmptyState
          className="max-w-md p-6"
          text="Chưa có phương án để chấm. Bạn tạo phương án ở bước Resources."
          action={
            <Button size="sm" onClick={() => navigate(screenPath(projectId, 'resources'))}>
              Go to Resources
            </Button>
          }
        />
      </div>
    );
  }

  const scoreOf = (id: string) => {
    const e = evaluations.data?.find((x) => x.optionId === id);
    return e?.isCurrent ? (e.evaluation?.total ?? null) : null;
  };
  const fixingAgent = state?.runningAgentId === 'text' || state?.runningAgentId === 'color' ? state.runningAgentId : null;
  const isScoring = state?.runningAgentId === 'critic' || score.isPending;
  const startError = score.error ?? runAgent.error ?? runTeam.error ?? select.error;

  const runStrip = (id: AgentId) => {
    if (id === 'critic') score.mutate(option.id);
    else if (id === 'text' || id === 'color') runAgent.mutate({ agentId: id, optionId: option.id, input: { mode: 'fix' } });
    else if (id === 'research') runAgent.mutate({ agentId: 'research' });
  };

  const primary = isApproved ? (
    <Button variant="primary" size="lg" onClick={() => navigate(screenPath(projectId, 'export'))}>
      <CheckCircle2 className="h-4 w-4" aria-hidden />
      Approved · open export
    </Button>
  ) : (
    <Button
      variant="primary"
      size="lg"
      disabled={!isPass || !canAct || approve.isPending}
      onClick={() => approve.mutate(undefined, { onSuccess: () => navigate(screenPath(projectId, 'export')) })}
      title={!isPass ? `Cần từ ${APPROVAL_THRESHOLD} điểm` : undefined}
    >
      {isPass ? 'Approve and export' : `Approve · needs ${APPROVAL_THRESHOLD}`}
      {isPass && <ArrowRight className="h-4 w-4" aria-hidden />}
    </Button>
  );

  return (
    <div className="scrollbar-thin flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex items-start justify-between gap-6 px-6 pt-6">
        <div>
          <h1 className="text-xl font-semibold">Evaluate</h1>
          <p className="mt-1 max-w-2xl text-xs text-text-2">Chấm theo tiêu chí rõ ràng, so với thumbnail đối chiếu, rồi A/B test trên kênh. Bạn quyết định có dùng hay không.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="ghost" onClick={() => navigate(screenPath(projectId, 'design'))}>
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Back to design
          </Button>
          <Button variant="outline" onClick={() => runTeam.mutate({ team: 'fix', optionId: option.id })} disabled={!canAct || fixable.length === 0}>
            <Wand2 className="h-4 w-4" aria-hidden />
            Fix everything with AI
          </Button>
          {primary}
        </div>
      </div>

      <div className="grid grid-cols-5 gap-2 px-6 pt-4" aria-label="AI agents for this step">
        {STRIP.map((id) => {
          const r = latestRun(state, id);
          const status = agentStatus(r, state?.runningAgentId === id);
          const runLabel = id === 'critic' ? (r ? 'Score again' : 'Score') : id === 'research' ? 'Refresh' : id === 'test' ? undefined : 'Fix';
          return (
            <AgentCard
              key={id}
              agentId={id}
              run={r}
              status={status}
              compact
              runLabel={runLabel}
              canRun={canAct}
              disabledReason={pending ? 'Giữ hoặc bỏ đề xuất trước' : undefined}
              onRun={id === 'test' ? undefined : () => runStrip(id)}
            />
          );
        })}
      </div>

      {(approve.error || startError) && (
        <div className="px-6 pt-3">
          <Banner tone="danger">{errorMessage(approve.error ?? startError)}</Banner>
        </div>
      )}
      {isApproved && (
        <div className="px-6 pt-3">
          <Banner tone="success">Đã duyệt option {option.label} với {total ?? evaluation?.total} điểm. Nếu bạn sửa thiết kế, cần chấm và duyệt lại trước khi xuất.</Banner>
        </div>
      )}
      {pending && (
        <section className="mx-6 mt-3 rounded-card border border-accent/50 bg-surface p-4" aria-label="Proposal" aria-live="polite">
          <ProposalCard projectId={projectId} pending={pending} document={option.document} version={option.documentVersion} thumbWidth={200} />
          <p className="mt-1 text-[11px] text-text-3">Giữ thì Critic agent tự chấm lại.</p>
        </section>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,380px)_minmax(0,1fr)_minmax(0,1fr)] gap-4 p-6">
        <div className="space-y-4">
          <section className="rounded-card border border-border bg-surface p-4">
            <DocumentView document={option.document} width={346} ariaLabel={`Option ${option.label}`} />
            <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Options">
              {bundle.options.map((o) => {
                const s = scoreOf(o.id);
                const isSelected = o.id === option.id;
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={!canAct && !isSelected}
                    onClick={() => !isSelected && select.mutate(o.id)}
                    className={cn('flex h-9 items-center justify-between rounded border px-2.5 text-sm', isSelected ? 'border-accent bg-accent-soft text-text' : 'border-border-strong text-text-2 hover:text-text')}
                  >
                    <span>Option {o.label}</span>
                    <span className={cn('num text-xs', s !== null && s < APPROVAL_THRESHOLD && 'text-danger')}>{s ?? '—'}</span>
                  </button>
                );
              })}
            </div>
          </section>
          <YoutubePreview document={option.document} title={bundle.project.videoTitle} channel={bundle.channel.name} />
        </div>
        <ScoreCard
          label={option.label}
          standard={bundle.standard}
          referenceAverages={referenceAverages}
          evaluation={evaluation}
          isCurrent={isCurrent}
          isLoading={evaluations.isLoading}
          isScoring={isScoring}
          canAct={canAct}
          fixingAgent={fixingAgent}
          onFix={(agentId) => runAgent.mutate({ agentId, optionId: option.id, input: { mode: 'fix' } })}
          onScore={() => score.mutate(option.id)}
        />
        <div className="space-y-4">
          <BenchmarkTable
            yours={option.document}
            yoursLabel={`Yours · option ${option.label}`}
            yourScore={total}
            benchmarks={comparable}
            standard={bundle.standard}
            onRefresh={() => runAgent.mutate({ agentId: 'research' })}
            canRefresh={canAct}
          />
          <AbTestCard projectId={projectId} options={bundle.options} scoreOf={scoreOf} currentOptionId={option.id} canStart={canAct} testRun={latestRun(state, 'test')} onUseOption={(id) => select.mutate(id)} />
        </div>
      </div>
    </div>
  );
}
