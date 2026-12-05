import { APPROVAL_THRESHOLD, isCriterionGood, TEAMS, type AgentId, type ProjectBundle } from '@thumbdesk/shared';
import { ArrowLeft, ArrowRight, CheckCircle2, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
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
import { StatusDot } from '@/components/ui/status';
import { useSelectOption } from '@/data/use-project-actions';
import { AbTestCard } from './ab-test-card';
import { BenchmarkTable } from './benchmark-table';
import { CriteriaComparison } from './criteria-comparison';
import { ThumbnailChecks } from './thumbnail-checks';
import { useApprove, useScore } from './useEvaluate';
import { useEvaluations } from '@/data/use-evaluations';
import { useReferenceColors, useThumbnailFacts } from './use-thumbnail-facts';
import { YoutubePlacements, type FeedReference } from './youtube-placements';

const STRIP: AgentId[] = ['critic', 'text', 'color', 'research', 'test'];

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
  const abTestCard = useRef<HTMLDivElement>(null);

  const state = agentState.data;
  const pending = pendingProposal(state, option?.id);
  const isBusy = agentState.isWorking || score.isPending || runAgent.isPending || runTeam.isPending || select.isPending;
  const canAct = !isBusy && !pending;
  // Reference pictures scored on the current topic version; older rows when there is no topic.
  const comparable = bundle.standard ? bundle.benchmarks.filter((b) => b.standardVersionId === bundle.standard?.versionId) : bundle.benchmarks;
  // Idea samples with no score on the current topic version cannot be compared yet.
  const unscoredSamples = bundle.ideaReferences.filter((r) => !comparable.some((b) => b.source === 'idea' && b.ideaReferenceId === r.id));
  const { facts, error: factsError, retry: retryFacts } = useThumbnailFacts(option?.document ?? null);
  // The feed test and the colour check use the topic's references, scored or not.
  const feedReferences = useMemo<FeedReference[]>(() => {
    const seen = new Set<string>();
    const own = bundle.benchmarks.filter((b) => b.source !== 'idea' && !seen.has(b.thumbnailFileId) && seen.add(b.thumbnailFileId));
    return own.map((b) => ({ id: b.id, fileId: b.thumbnailFileId, label: b.label, source: b.source === 'standard' ? (bundle.standard?.name ?? 'Reference') : b.source === 'own_channel' ? bundle.channel.name : 'Reference' }));
  }, [bundle.benchmarks, bundle.standard, bundle.channel.name]);
  const referenceColors = useReferenceColors(useMemo(() => feedReferences.map((r) => r.fileId), [feedReferences]));
  const current = evaluations.data?.find((e) => e.optionId === option?.id);
  const evaluation = current?.evaluation ?? null;
  const isCurrent = Boolean(current?.isCurrent);
  const total = isCurrent ? (evaluation?.total ?? null) : null;
  // A simulated score is shown but never opens the gate; the API refuses it too.
  const isSimulated = Boolean(isCurrent && evaluation?.isSimulated);
  const isPass = total !== null && total >= APPROVAL_THRESHOLD && !isSimulated;
  const isApproved = Boolean(option && bundle.project.approvedOptionId === option.id && bundle.project.approvedDocumentVersion === option.documentVersion && bundle.project.approvedAt);
  const fixable = evaluation && isCurrent ? evaluation.criteria.filter((c) => c.fixAgent && !isCriterionGood(c)) : [];

  // Score the open option once when it has no score for its current version. The other options
  // wait for their "Score" button: with a real critic every score is a slow model call.
  useEffect(() => {
    if (!option || !evaluations.data || isBusy || pending) return;
    const key = `${option.id}:${option.documentVersion}`;
    if (evaluations.data.find((e) => e.optionId === option.id)?.isCurrent || autoScored.current.has(key)) return;
    autoScored.current.add(key);
    score.mutate(option.id);
  }, [option, evaluations.data, isBusy, pending, score]);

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

  /** The option's score for its current version, or null when it has none. */
  const currentScore = (id: string) => {
    const e = evaluations.data?.find((x) => x.optionId === id);
    return e?.isCurrent ? e.evaluation : null;
  };
  const scoreOf = (id: string) => currentScore(id)?.total ?? null;
  const isScoreSimulated = (id: string) => Boolean(currentScore(id)?.isSimulated);
  const fixingAgent = state?.runningAgentId && (TEAMS.fix as readonly AgentId[]).includes(state.runningAgentId) ? state.runningAgentId : null;
  const isScoring = state?.runningAgentId === 'critic' || score.isPending;
  const startError = score.error ?? runAgent.error ?? runTeam.error ?? select.error;

  const runStrip = (id: AgentId) => {
    if (id === 'critic') score.mutate(option.id);
    else if (id === 'text' || id === 'color') runAgent.mutate({ agentId: id, optionId: option.id, input: { mode: 'fix' } });
    else if (id === 'research') runAgent.mutate({ agentId: 'research' });
    else if (id === 'test') {
      // The Test agent works from the A/B test card, where the user picks the method and the options.
      abTestCard.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      abTestCard.current?.focus({ preventScroll: true });
    }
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
      title={isSimulated ? 'Điểm giả lập không dùng để duyệt. Cần điểm thật.' : !isPass ? `Cần từ ${APPROVAL_THRESHOLD} điểm` : undefined}
    >
      {isPass ? 'Approve and export' : isSimulated ? 'Approve · needs a real score' : `Approve · needs ${APPROVAL_THRESHOLD}`}
      {isPass && <ArrowRight className="h-4 w-4" aria-hidden />}
    </Button>
  );

  return (
    <div className="scrollbar-thin flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex items-start justify-between gap-6 px-6 pt-6">
        <div>
          <h1 className="text-xl font-semibold">Evaluate</h1>
          <p className="mt-1 max-w-2xl text-xs text-text-2">Chấm theo tiêu chí của chủ đề, so từng tiêu chí với ảnh tham chiếu và mẫu ý tưởng của bạn, xem ảnh ở mọi chỗ YouTube hiển thị, rồi A/B test trên kênh. Bạn quyết định có dùng hay không.</p>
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
          const runLabel = id === 'critic' ? (r ? 'Score again' : 'Score') : id === 'research' ? 'Refresh' : id === 'test' ? 'Open A/B test' : 'Fix';
          return (
            <AgentCard
              key={id}
              agentId={id}
              run={r}
              status={status}
              compact
              runLabel={runLabel}
              canRun={canAct || id === 'test'}
              disabledReason={pending ? 'Giữ hoặc bỏ đề xuất trước' : undefined}
              onRun={() => runStrip(id)}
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

      <div className="grid grid-cols-[minmax(0,380px)_minmax(0,1fr)] items-start gap-4 px-6 pt-6">
        <div className="space-y-4">
          <section className="rounded-card border border-border bg-surface p-4">
            <DocumentView document={option.document} width={346} ariaLabel={`Option ${option.label}`} />
            <div className="mt-3 space-y-1.5" role="radiogroup" aria-label="Options">
              {bundle.options.map((o) => {
                const s = currentScore(o.id);
                const isSelected = o.id === option.id;
                const isScoringThis = isScoring && score.variables === o.id;
                const hasOldScore = Boolean(evaluations.data?.find((e) => e.optionId === o.id)?.evaluation);
                return (
                  <div key={o.id} className="flex items-center gap-2">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      disabled={!canAct && !isSelected}
                      onClick={() => !isSelected && select.mutate(o.id)}
                      className={cn('flex h-9 min-w-0 flex-1 items-center justify-between gap-2 rounded border px-2.5 text-sm', isSelected ? 'border-accent bg-accent-soft text-text' : 'border-border-strong text-text-2 hover:text-text')}
                    >
                      <span className="shrink-0">Option {o.label}</span>
                      {s ? (
                        <span className="flex min-w-0 items-center gap-2">
                          {s.isSimulated && <StatusDot tone="warning" label="Simulated score" className="text-[11px]" />}
                          <span className={cn('num text-xs', s.total < APPROVAL_THRESHOLD && 'text-danger')}>{s.total}</span>
                        </span>
                      ) : (
                        <span className="truncate text-xs text-text-3">{isScoringThis ? 'Scoring…' : hasOldScore ? 'Score out of date' : 'Not scored yet'}</span>
                      )}
                    </button>
                    {!s && !isSelected && (
                      <Button size="sm" variant="outline" onClick={() => score.mutate(o.id)} disabled={!canAct} aria-label={`Score option ${o.label}`}>
                        Score
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
        <CriteriaComparison
          label={option.label}
          standard={bundle.standard}
          benchmarks={comparable}
          staleReferences={bundle.benchmarks.length - comparable.length}
          onScoreReferences={() => runAgent.mutate({ agentId: 'research' })}
          unscoredSamples={unscoredSamples.length}
          onScoreSample={() => unscoredSamples[0] && runAgent.mutate({ agentId: 'research', input: { mode: 'idea_reference', ideaReferenceId: unscoredSamples[0].id } })}
          evaluation={evaluation}
          isCurrent={isCurrent}
          isLoading={evaluations.isLoading}
          isScoring={isScoring}
          canAct={canAct}
          fixingAgent={fixingAgent}
          onFix={(agentId) => runAgent.mutate({ agentId, optionId: option.id, input: { mode: 'fix' } })}
          onScore={() => score.mutate(option.id)}
        />
      </div>

      <div className="px-6 pt-4">
        <YoutubePlacements document={option.document} facts={facts} title={bundle.project.videoTitle} channel={bundle.channel.name} references={feedReferences} />
      </div>

      <div className="grid grid-cols-3 items-start gap-4 p-6 pt-4">
        <ThumbnailChecks facts={facts} error={factsError} onRetry={retryFacts} title={bundle.project.videoTitle} referenceColors={referenceColors.colors} failedReferences={referenceColors.failed} />
        <BenchmarkTable
          yours={option.document}
          yoursLabel={`Yours · option ${option.label}`}
          yourScore={total}
          isYourScoreSimulated={isSimulated}
          benchmarks={comparable}
          standard={bundle.standard}
          onRefresh={() => runAgent.mutate({ agentId: 'research' })}
          canRefresh={canAct}
        />
        <div ref={abTestCard} tabIndex={-1} className="rounded-card focus:outline-none focus:ring-2 focus:ring-accent/60">
          <AbTestCard projectId={projectId} options={bundle.options} scoreOf={scoreOf} isScoreSimulated={isScoreSimulated} currentOptionId={option.id} canStart={canAct} testRun={latestRun(state, 'test')} onUseOption={(id) => select.mutate(id)} />
        </div>
      </div>
    </div>
  );
}
