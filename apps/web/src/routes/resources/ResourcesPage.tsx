import { AGENT_META, TEAMS, type AgentId, type ProjectBundle } from '@thumbdesk/shared';
import { ArrowRight, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { navigate, screenPath } from '@/lib/router';
import { latestRun, useAgentState, useRunAgent, useRunTeam } from '@/data/use-agent-state';
import { AgentCard, agentStatus } from '@/components/agent-card';
import { LessonsPanel } from '@/components/lessons-panel';
import { usePriceSuffix } from '@/components/use-credits';
import { Button } from '@/components/ui/button';
import { Banner, SkeletonRows } from '@/components/ui/feedback';
import { Dot } from '@/components/ui/status';
import { DescribeCard, draftChanges, savedDraft, type DescribeDraft } from './describe-card';
import { IdeaReferencesCard } from './idea-references-card';
import { SourceImagesCard } from './source-images-card';
import { TopicStandardCard } from './topic-standard-card';
import { useUpdateProject } from './useResources';

const STEP_AGENTS = TEAMS.create;

export function ResourcesPage({ bundle }: { bundle: ProjectBundle }) {
  const projectId = bundle.project.id;
  const [draft, setDraft] = useState<DescribeDraft>(() => savedDraft(bundle));
  const agentState = useAgentState(projectId);
  const runAgent = useRunAgent(projectId);
  const runTeam = useRunTeam(projectId);
  const update = useUpdateProject(projectId);
  const createPrice = usePriceSuffix(TEAMS.create);

  const state = agentState.data;
  const isBusy = agentState.isWorking || runAgent.isPending || runTeam.isPending;
  const hasDescription = draft.description.trim().length > 0;
  const hasImages = bundle.sourceImages.length > 0;
  const hasOptions = bundle.options.length > 0;
  // The idea agent builds the first three options on a Background photo. Once they exist, any photo is enough.
  const needsBackground = !hasOptions && !bundle.sourceImages.some((s) => s.layerKind === 'background');
  const needsPhoto = needsBackground || !hasImages;
  const team = state?.activeTeamRun?.team === 'create' ? state.activeTeamRun : null;
  const doneCount = STEP_AGENTS.filter((id) => latestRun(state, id)?.status === 'done').length;

  const photoStep = needsBackground ? 'thêm một ảnh vào vùng Background. AI dựng 3 phương án trên ảnh nền' : 'thêm ít nhất một ảnh';
  // Not a block: a thumbnail on a background alone is possible, but usually a photo failed or was forgotten (docs/08 #2).
  const hasNoSubject = !hasOptions && !needsPhoto && !bundle.sourceImages.some((s) => s.layerKind === 'character' || s.layerKind === 'prop');
  const missing = !hasDescription && needsPhoto ? `Bạn viết mô tả và ${photoStep}.` : !hasDescription ? 'Bạn viết mô tả để đội AI biết cần làm gì.' : needsPhoto ? `Bạn ${photoStep}.` : null;

  /** Saves any unsaved text first, so the Brief agent reads what the user sees. */
  const saveDraft = async () => {
    const changes = draftChanges(draft, savedDraft(bundle));
    if (Object.keys(changes).length > 0) await update.mutateAsync(changes);
  };

  const createWithAi = async () => {
    await saveDraft();
    runTeam.mutate({ team: 'create' });
  };

  const run = async (agentId: AgentId) => {
    if (agentId === 'brief') await saveDraft();
    runAgent.mutate({ agentId });
  };

  const startError = runTeam.error ?? runAgent.error ?? update.error;
  const failedTeamAgent = team?.status === 'failed' ? team.currentAgentId : null;

  const primary = isBusy ? (
    <Button variant="primary" size="lg" disabled>
      <Sparkles className="h-4 w-4 animate-pulse" aria-hidden />
      AI team is working…
    </Button>
  ) : hasOptions ? (
    <Button variant="primary" size="lg" onClick={() => navigate(screenPath(projectId, 'design'))}>
      Open the 3 options
      <ArrowRight className="h-4 w-4" aria-hidden />
    </Button>
  ) : (
    <Button variant="primary" size="lg" onClick={() => void createWithAi()} disabled={Boolean(missing)} title={missing ?? undefined}>
      <Sparkles className="h-4 w-4" aria-hidden />
      Create with AI{createPrice}
    </Button>
  );

  return (
    <div className="flex min-h-0 flex-1">
      <div className="scrollbar-thin min-w-0 flex-1 overflow-y-auto p-6">
        <div className="mb-4 flex items-start justify-between gap-6">
          <div>
            <h1 className="text-xl font-semibold">What thumbnail do you need?</h1>
            <p className="mt-1 max-w-2xl text-xs text-text-2">Đưa bốn loại tài nguyên bên dưới rồi bấm một nút. Đội AI lo phần còn lại; bạn chọn phương án ở bước Design.</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            {primary}
            {!isBusy && hasOptions && (
              <Button size="sm" variant="ghost" onClick={() => void createWithAi()} disabled={Boolean(missing)}>
                Create again with AI
              </Button>
            )}
            {!isBusy && missing && <span className="max-w-xs text-right text-xs text-text-2">{missing}</span>}
            {!isBusy && !missing && hasNoSubject && (
              <span className="flex max-w-xs items-start gap-1.5 text-right text-xs text-text-2">
                <Dot tone="warning" className="mt-1 shrink-0" />
                Chưa có ảnh ở Character hay Props. Đội AI sẽ dựng phương án chỉ trên ảnh nền; bạn kiểm tra lại nếu có ảnh vừa tải lỗi.
              </span>
            )}
          </div>
        </div>
        {startError && (
          <Banner tone="danger" className="mb-4">
            {errorMessage(startError)}
          </Banner>
        )}
        <div className="grid grid-cols-2 gap-4">
          <DescribeCard bundle={bundle} draft={draft} onDraft={setDraft} />
          <SourceImagesCard bundle={bundle} disabled={isBusy} />
          <TopicStandardCard bundle={bundle} onResearch={() => void run('research')} isResearching={state?.runningAgentId === 'research' && !latestRun(state, 'research')?.ideaReferenceId} canRun={!isBusy} />
          <IdeaReferencesCard
            bundle={bundle}
            state={state}
            disabled={isBusy}
            onReadIdea={(ideaReferenceId) => runAgent.mutate({ agentId: 'idea', input: { mode: 'learn', ideaReferenceId } })}
            onScoreStandard={(ideaReferenceId) => runAgent.mutate({ agentId: 'research', input: { mode: 'idea_reference', ideaReferenceId } })}
          />
        </div>
      </div>
      <aside className="scrollbar-thin flex w-[320px] shrink-0 flex-col gap-3 overflow-y-auto border-l border-border bg-surface/40 p-4" aria-label="AI team for this step">
        <div>
          <h2 className="text-lg font-semibold">AI team · this step</h2>
          <p className="mt-0.5 text-xs text-text-2">Mỗi agent làm một việc. Bấm nút hồng phía trên để chạy cả đội, hoặc chạy riêng từng agent.</p>
        </div>
        {agentState.isLoading ? (
          <SkeletonRows rows={4} />
        ) : agentState.isError ? (
          <Banner tone="danger" action={<Button size="sm" onClick={() => void agentState.refetch()}>Retry</Button>}>
            {errorMessage(agentState.error)}
          </Banner>
        ) : (
          STEP_AGENTS.map((id) => {
            const r = latestRun(state, id);
            const isRunning = state?.runningAgentId === id;
            const status = agentStatus(r, isRunning);
            const needsInput = (id === 'brief' && !hasDescription) || (id === 'cutout' && !hasImages) || (id === 'idea' && needsBackground);
            return (
              <AgentCard
                key={id}
                agentId={id}
                run={r}
                status={team?.status === 'running' && !isRunning && team.currentAgentId && STEP_AGENTS.indexOf(id) > STEP_AGENTS.indexOf(team.currentAgentId as (typeof STEP_AGENTS)[number]) ? 'waiting' : status}
                canRun={!isBusy && !needsInput}
                disabledReason={needsInput ? (id === 'brief' ? 'Cần mô tả' : id === 'idea' ? 'Cần ảnh Background' : 'Cần ảnh') : undefined}
                onRun={() => void run(id)}
                note={id === 'brief' && bundle.project.briefState === 'stale' ? 'Yêu cầu đã đổi. Brief tự viết lại trước agent cần nó.' : undefined}
              />
            );
          })
        )}
        <LessonsPanel projectId={projectId} state={state} isBusy={isBusy} className="p-3" />
        <p className="text-xs text-text-2">
          {failedTeamAgent ? `Dừng ở ${AGENT_META[failedTeamAgent].label}. Bạn sửa rồi chạy lại.` : hasOptions && doneCount === STEP_AGENTS.length && !isBusy ? 'Cả đội đã xong. Bạn chỉ cần mở 3 phương án và chọn.' : `${doneCount} of ${STEP_AGENTS.length} agents done`}
        </p>
      </aside>
    </div>
  );
}
