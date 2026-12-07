import { AGENT_META, APPROVAL_THRESHOLD, isCriterionGood, missingMustHaves, TEAMS, type AgentId, type ProjectBundle } from '@thumbdesk/shared';
import { ArrowLeft, ArrowRight, CheckCircle2, RotateCcw, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { navigate, screenPath } from '@/lib/router';
import { DocumentView } from '@/canvas/document-view';
import { pendingProposal } from '@/data/pending-proposal';
import { latestRun, useAgentState, useRunAgent, useRunTeam } from '@/data/use-agent-state';
import { selectedOption } from '@/data/use-project';
import { AGENT_STATUS, agentStatus } from '@/components/agent-card';
import { StopAgentsButton } from '@/components/stop-agents-button';
import { OptionsSideBySide } from '@/components/options-side-by-side';
import { ProposalCard } from '@/components/proposal-card';
import { Button } from '@/components/ui/button';
import { Banner, EmptyState } from '@/components/ui/feedback';
import { Checkbox } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { useSelectOption } from '@/data/use-project-actions';
import { AbTestCard } from './ab-test-card';
import { BriefInUse } from './brief-in-use';
import { BenchmarkTable } from './benchmark-table';
import { CriteriaComparison } from './criteria-comparison';
import { FeedSimulator } from './feed-simulator';
import { MustHaveCheck } from './must-have-check';
import { runChecks, ThumbnailChecks } from './thumbnail-checks';
import { useApprove, useScore } from './useEvaluate';
import { useEvaluations } from '@/data/use-evaluations';
import { useReferenceColors, useThumbnailFacts } from './use-thumbnail-facts';
import { YoutubePlacements, type FeedReference } from './youtube-placements';
import { priceOf, priceSuffix, useCreditSummary } from '@/components/use-credits';

const TEAM: AgentId[] = ['critic', 'text', 'color', 'research', 'test'];

type Tab = 'criteria' | 'options' | 'youtube' | 'feed' | 'compare';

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
  const credits = useCreditSummary();
  const autoScored = useRef(new Set<string>());
  const [tab, setTab] = useState<Tab>('criteria');
  /** The user saw the missing must-haves and approves anyway; reset when the score changes. */
  const [acceptsMissing, setAcceptsMissing] = useState(false);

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
  const checks = useMemo(() => (facts ? runChecks(facts, bundle.project.videoTitle, referenceColors.colors, referenceColors.failed) : null), [facts, bundle.project.videoTitle, referenceColors.colors, referenceColors.failed]);
  const issueCount = (checks ?? []).filter((c) => c.tone === 'warning' || c.tone === 'danger').length;
  const current = evaluations.data?.find((e) => e.optionId === option?.id);
  const evaluation = current?.evaluation ?? null;
  const isCurrent = Boolean(current?.isCurrent);
  const total = isCurrent ? (evaluation?.total ?? null) : null;
  // A simulated score is shown but never opens the gate; the API refuses it too.
  const isSimulated = Boolean(isCurrent && evaluation?.isSimulated);
  // A draft score (docs/12 #13) is shown as such and never opens the gate either.
  const isDraft = Boolean(isCurrent && evaluation?.isDraft);
  const isPass = total !== null && total >= APPROVAL_THRESHOLD && !isSimulated && !isDraft;
  // A real score kept for this version: scoring again waits for a change to the design, brief or criteria.
  const isKept = Boolean(current?.isKept);
  const missing = isCurrent && evaluation ? missingMustHaves(evaluation) : [];
  useEffect(() => setAcceptsMissing(false), [evaluation?.id]);
  const isApproved = Boolean(option && bundle.project.approvedOptionId === option.id && bundle.project.approvedDocumentVersion === option.documentVersion && bundle.project.approvedAt);
  const fixable = evaluation && isCurrent ? evaluation.criteria.filter((c) => c.fixAgent && !isCriterionGood(c)) : [];

  // Score the open option once when it has no full score for its current version (a draft score
  // does not count). The other options wait for their "Score" button: with a real critic every
  // score is a slow model call.
  // When scoring costs credits it waits for the Score button, which shows the price.
  const isScoreCharged = priceOf(credits.data, ['critic']) > 0;
  useEffect(() => {
    if (!option || !evaluations.data || isBusy || pending || credits.isPending || isScoreCharged) return;
    const key = `${option.id}:${option.documentVersion}`;
    const shown = evaluations.data.find((e) => e.optionId === option.id);
    if ((shown?.isCurrent && !shown.evaluation?.isDraft) || autoScored.current.has(key)) return;
    autoScored.current.add(key);
    score.mutate(option.id);
  }, [option, evaluations.data, isBusy, pending, score, credits.isPending, isScoreCharged]);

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
  // A score on an out-of-date brief starts with the brief agent; the score follows it.
  const isUpdatingBrief = state?.runningAgentId === 'brief';
  const isScoring = state?.runningAgentId === 'critic' || isUpdatingBrief || score.isPending;
  const startError = score.error ?? runAgent.error ?? runTeam.error ?? select.error;

  const primary = isApproved ? (
    <Button variant="primary" size="lg" onClick={() => navigate(screenPath(projectId, 'export'))}>
      <CheckCircle2 className="h-4 w-4" aria-hidden />
      Approved · open export
    </Button>
  ) : (
    <Button
      variant="primary"
      size="lg"
      disabled={!isPass || !canAct || approve.isPending || (missing.length > 0 && !acceptsMissing)}
      onClick={() => approve.mutate(missing.length > 0 ? { acceptMissingMustHaves: true } : {}, { onSuccess: () => navigate(screenPath(projectId, 'export')) })}
      title={
        isSimulated
          ? 'Điểm giả lập không dùng để duyệt. Cần điểm thật.'
          : isDraft
            ? 'Điểm nháp không dùng để duyệt. Bạn bấm Full score để Critic chấm đầy đủ.'
          : !isPass
            ? `Cần từ ${APPROVAL_THRESHOLD} điểm`
            : missing.length > 0 && !acceptsMissing
              ? 'Thiết kế còn thiếu điều brief yêu cầu. Bạn thêm vào, hoặc đánh dấu duyệt khi thiếu ở cột trái.'
              : undefined
      }
    >
      {isPass ? 'Approve and export' : isSimulated ? 'Approve · needs a real score' : isDraft ? 'Approve · needs a full score' : `Approve · needs ${APPROVAL_THRESHOLD}`}
      {isPass && <ArrowRight className="h-4 w-4" aria-hidden />}
    </Button>
  );

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'criteria', label: total !== null ? `Criteria · ${total}` : 'Criteria' },
    { id: 'options', label: bundle.options.length > 1 ? `${bundle.options.length} options side by side` : 'Options side by side' },
    { id: 'youtube', label: checks && issueCount > 0 ? `On YouTube · ${issueCount} to look at` : 'On YouTube' },
    { id: 'feed', label: 'Feed test' },
    { id: 'compare', label: 'References and A/B test' },
  ];

  return (
    <div className="scrollbar-thin flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex items-start justify-between gap-6 px-6 pt-6">
        <div>
          <h1 className="text-xl font-semibold">Evaluate</h1>
          <p className="mt-1 max-w-2xl text-xs text-text-2">Chấm theo tiêu chí của chủ đề, xem ảnh ở mọi chỗ YouTube hiển thị và giữa video thật, rồi A/B test. Bạn quyết định có dùng hay không.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="ghost" onClick={() => navigate(screenPath(projectId, 'design'))}>
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Back to design
          </Button>
          <Button variant="outline" onClick={() => runTeam.mutate({ team: 'fix', optionId: option.id })} disabled={!canAct || fixable.length === 0}>
            <Wand2 className="h-4 w-4" aria-hidden />
            Fix everything with AI{priceSuffix(credits.data, fixable.flatMap((c) => (c.fixAgent ? [c.fixAgent] : [])))}
          </Button>
          {primary}
        </div>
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

      <div className="grid grid-cols-[300px_minmax(0,1fr)] items-start gap-4 p-6 pt-4">
        <aside className="sticky top-4 space-y-3 rounded-card border border-border bg-surface p-4" aria-label="Option and score">
          <DocumentView document={option.document} width={266} ariaLabel={`Option ${option.label}`} />
          <div className="flex items-end justify-between gap-2">
            <div>
              <p className="num text-2xl font-semibold leading-none">
                {total ?? '—'}
                <span className="text-sm font-normal text-text-2">/100</span>
              </p>
              <div className="mt-1.5">
                {isScoring ? (
                  <StatusDot tone="accent" label={isUpdatingBrief ? 'Updating brief…' : 'Scoring…'} isPulsing />
                ) : total === null ? (
                  <StatusDot tone="muted" label={evaluation ? 'Score out of date' : 'Not scored yet'} />
                ) : isSimulated ? (
                  <StatusDot tone="warning" label={isDraft ? 'Draft score · simulated' : 'Simulated score'} />
                ) : isDraft ? (
                  <StatusDot tone="warning" label="Draft score" />
                ) : (
                  <StatusDot tone={isPass ? 'success' : 'danger'} label={isPass ? 'Pass' : `Below ${APPROVAL_THRESHOLD}`} />
                )}
              </div>
            </div>
            {isKept ? (
              <span title="Điểm thật của bản này được giữ, không chấm lại để tránh điểm dao động và tốn thêm lượt gọi AI. Sửa thiết kế, brief hoặc tiêu chí thì chấm lại được.">
                <StatusDot tone="muted" label="Score kept" className="text-[11px] text-text-2" />
              </span>
            ) : (
              <Button size="sm" variant="outline" onClick={() => score.mutate(option.id)} disabled={!canAct}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                {isDraft ? 'Full score' : evaluation ? 'Score again' : 'Score'}
                {priceSuffix(credits.data, ['critic'])}
              </Button>
            )}
          </div>
          {isCurrent && evaluation?.change && (
            <p className="text-[11px] text-text-2">
              Điểm đổi từ <span className="num">{evaluation.change.previousTotal}</span> vì {evaluation.change.cause === 'brief' ? 'brief' : 'bộ tiêu chí'} đổi; thiết kế giữ nguyên.
            </p>
          )}
          <MustHaveCheck brief={bundle.project.brief} evaluation={evaluation} isCurrent={isCurrent} />
          {isPass && missing.length > 0 && !isApproved && (
            <Checkbox
              checked={acceptsMissing}
              onChange={setAcceptsMissing}
              disabled={!canAct}
              label={`Approve without ${missing.map((m) => m.item).join(', ')}`}
              description="Lịch sử sẽ ghi bạn duyệt khi thiếu điều này."
            />
          )}
          <div className="space-y-1.5" role="radiogroup" aria-label="Options">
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
                    className={cn('flex h-8 min-w-0 flex-1 items-center justify-between gap-2 rounded border px-2.5 text-sm', isSelected ? 'border-accent bg-accent-soft text-text' : 'border-border-strong text-text-2 hover:text-text')}
                  >
                    <span className="shrink-0">Option {o.label}</span>
                    {s ? (
                      <span className="flex min-w-0 items-center gap-2">
                        {s.isDraft && <StatusDot tone="warning" label="Draft" className="text-[11px]" />}
                        {s.isSimulated && <StatusDot tone="warning" label="Simulated" className="text-[11px]" />}
                        <span className={cn('num text-xs', s.total < APPROVAL_THRESHOLD && 'text-danger')}>{s.total}</span>
                      </span>
                    ) : (
                      <span className="truncate text-xs text-text-3">{isScoringThis ? 'Scoring…' : hasOldScore ? 'Out of date' : 'Not scored'}</span>
                    )}
                  </button>
                  {!s && !isSelected && (
                    <Button size="sm" variant="ghost" onClick={() => score.mutate(o.id)} disabled={!canAct} aria-label={`Score option ${o.label}`}>
                      Score
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
          <BriefInUse brief={bundle.project.brief} state={bundle.project.briefState} isUpdating={isUpdatingBrief} />
          <div className="border-t border-border pt-3">
            <h2 className="mb-1.5 text-xs font-medium text-text-2">AI team</h2>
            <ul className="space-y-1">
              {TEAM.map((id) => {
                const r = latestRun(state, id);
                const status = agentStatus(r, state?.runningAgentId === id);
                const line = status === 'failed' ? (r?.errorMessage ?? 'Agent lỗi.') : (r?.resultNote ?? AGENT_META[id].job);
                return (
                  <li key={id} className="flex items-center gap-2 text-xs" title={line}>
                    <span className="min-w-0 flex-1 truncate">{AGENT_META[id].label}</span>
                    <StatusDot tone={AGENT_STATUS[status].tone} label={AGENT_STATUS[status].label} isPulsing={status === 'working'} className="text-[11px] text-text-2" />
                    {status === 'working' && r?.status === 'running' && <StopAgentsButton projectId={projectId} />}
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>

        <div className="min-w-0">
          <div role="tablist" aria-label="Evaluate views" className="mb-3 flex gap-1 border-b border-border">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`panel-${t.id}`}
                onClick={() => setTab(t.id)}
                className={cn('-mb-px border-b-2 px-3 py-2 text-sm', tab === t.id ? 'border-accent text-text' : 'border-transparent text-text-2 hover:text-text')}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="space-y-4">
            {tab === 'criteria' && (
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
                documentVersion={option.documentVersion}
                isLoading={evaluations.isLoading}
                isScoring={isScoring}
                canAct={canAct}
                fixingAgent={fixingAgent}
                onFix={(agentId) => runAgent.mutate({ agentId, optionId: option.id, input: { mode: 'fix' } })}
                onScore={() => score.mutate(option.id)}
              />
            )}
            {tab === 'options' && (
              <OptionsSideBySide
                options={bundle.options}
                evaluations={evaluations.data}
                selectedId={option.id}
                isSelectDisabled={!canAct}
                onSelect={(id) => select.mutate(id)}
                onScore={(id) => score.mutate(id)}
                scoringId={isScoring ? (score.variables ?? (state?.runningAgentId === 'critic' ? option.id : null)) : null}
                canScore={canAct}
                showCriteria
              />
            )}
            {tab === 'youtube' && (
              <>
                <ThumbnailChecks checks={checks} error={factsError} onRetry={retryFacts} />
                <YoutubePlacements document={option.document} facts={facts} title={bundle.project.videoTitle} channel={bundle.channel.name} />
              </>
            )}
            {tab === 'feed' && <FeedSimulator projectId={projectId} document={option.document} title={bundle.project.videoTitle} channel={bundle.channel.name} references={feedReferences} />}
            {tab === 'compare' && (
              <div className="grid grid-cols-2 items-start gap-4">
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
                <AbTestCard projectId={projectId} options={bundle.options} scoreOf={scoreOf} isScoreSimulated={isScoreSimulated} currentOptionId={option.id} canStart={canAct} testRun={latestRun(state, 'test')} onUseOption={(id) => select.mutate(id)} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
