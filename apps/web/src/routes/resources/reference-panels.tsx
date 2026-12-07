import { buildRubric, type AgentRun, type Benchmark, type IdeaReference, type Standard } from '@thumbdesk/shared';
import { Loader2, Wand2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatDateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Banner, EmptyState, SkeletonRows } from '@/components/ui/feedback';
import { StatusDot, type Tone } from '@/components/ui/status';

/** How an agent's work on one reference stands: its last run for this reference, and whether it runs now. */
export type ReferenceWork = { isRunning: boolean; failed: AgentRun | null };

function Panel({ title, status, action, children }: { title: string; status: { tone: Tone; label: string }; action: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded border border-border bg-bg/40 p-3" aria-label={title}>
      <header className="mb-2 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{title}</h3>
          <StatusDot tone={status.tone} label={status.label} className="text-[11px] text-text-2" isPulsing={status.tone === 'accent'} />
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function AgentButton({ label, isRunning, disabled, onClick }: { label: string; isRunning: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <Button size="sm" variant="outline" onClick={onClick} disabled={disabled || isRunning}>
      {isRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Wand2 className="h-3.5 w-3.5" aria-hidden />}
      {label}
    </Button>
  );
}

const IDEA_ROWS = [
  ['hook', 'Hook'],
  ['composition', 'Composition'],
  ['text', 'Text style'],
  ['color', 'Color and light'],
  ['emotion', 'Emotion'],
] as const;

/** Table 1: the ideas the Idea agent read in the thumbnail, in words. */
export function IdeaPanel({ reference, work, canRun, onRead }: { reference: IdeaReference; work: ReferenceWork; canRun: boolean; onRead: () => void }) {
  const idea = reference.idea;
  const status = work.isRunning
    ? { tone: 'accent' as const, label: 'Idea agent working' }
    : work.failed
      ? { tone: 'danger' as const, label: 'Failed' }
      : !idea
        ? { tone: 'muted' as const, label: 'Not read yet' }
        : idea.isSimulated
          ? { tone: 'warning' as const, label: 'Simulated' }
          : { tone: 'success' as const, label: `Read · ${formatDateTime(idea.readAt)}` };
  const button = <AgentButton label={idea ? 'Read again' : 'Read idea with AI'} isRunning={work.isRunning} disabled={!canRun} onClick={onRead} />;
  return (
    <Panel title="Idea from this thumbnail" status={status} action={idea || work.failed || work.isRunning ? button : null}>
      {work.isRunning ? (
        <SkeletonRows rows={5} />
      ) : (
        <>
          {work.failed && (
            <Banner tone="danger" className="mb-2">
              {work.failed.errorMessage ?? 'Idea agent lỗi.'} Bạn bấm nút để đọc lại.
            </Banner>
          )}
          {!idea ? (
            !work.failed && <EmptyState text="Chưa đọc ý tưởng của mẫu này. Idea agent nhìn ảnh rồi ghi ý tưởng lại bằng chữ để đội AI học theo, không sao chép hình." action={button} />
          ) : (
            <>
              {idea.isSimulated && (
                <Banner tone="warning" className="mb-2">
                  Nội dung giả lập, chưa đọc từ ảnh, nên đội AI không dùng. Người cài ThumbDesk cho bạn có thể bật Idea agent thật.
                </Banner>
              )}
              <table className="w-full table-fixed text-left text-xs">
                <tbody className="divide-y divide-border">
                  {IDEA_ROWS.map(([key, label]) => (
                    <tr key={key}>
                      <th scope="row" className="w-28 py-1.5 pr-2 align-top font-normal text-text-3">
                        {label}
                      </th>
                      <td className="py-1.5 text-text">{idea[key]}</td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row" className="w-28 py-1.5 pr-2 align-top font-normal text-text-3">
                      Apply to your video
                    </th>
                    <td className="py-1.5 text-text">
                      <ul className="list-disc space-y-0.5 pl-4">
                        {idea.takeaways.map((t) => (
                          <li key={t}>{t}</li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="mt-2 text-[11px] text-text-3">AI · Idea agent. Đội AI đọc bảng này khi bạn bấm Create with AI.</p>
            </>
          )}
        </>
      )}
    </Panel>
  );
}

/** Table 2: the thumbnail scored on the project's criteria, the bar the designs are compared with. */
export function StandardPanel({
  score,
  standard,
  work,
  canRun,
  onScore,
}: {
  score: Benchmark | null;
  standard: Standard | null;
  work: ReferenceWork;
  canRun: boolean;
  onScore: () => void;
}) {
  const rubric = buildRubric(standard?.criteria);
  const rubricLabel = standard ? `${standard.name} v${standard.version}` : 'built-in rubric v1';
  const isOutOfDate = Boolean(score && score.standardVersionId !== (standard?.versionId ?? null));
  const status = work.isRunning
    ? { tone: 'accent' as const, label: 'Research agent working' }
    : work.failed
      ? { tone: 'danger' as const, label: 'Failed' }
      : !score
        ? { tone: 'muted' as const, label: 'Not scored yet' }
        : isOutOfDate
          ? { tone: 'warning' as const, label: 'Out of date' }
          : score.isSimulated
            ? { tone: 'warning' as const, label: 'Simulated score' }
            : { tone: 'success' as const, label: `Scored on ${rubricLabel}` };
  const button = <AgentButton label={score ? 'Score again' : 'Score standard with AI'} isRunning={work.isRunning} disabled={!canRun} onClick={onScore} />;
  return (
    <Panel title="Standard of this thumbnail" status={status} action={score || work.failed || work.isRunning ? button : null}>
      {work.isRunning ? (
        <SkeletonRows rows={5} />
      ) : (
        <>
          {work.failed && (
            <Banner tone="danger" className="mb-2">
              {work.failed.errorMessage ?? 'Research agent lỗi.'} Bạn bấm nút để chấm lại.
            </Banner>
          )}
          {!score ? (
            !work.failed && (
              <EmptyState
                text={`Chưa chấm mẫu này. Research agent chấm mẫu theo ${rubric.length} tiêu chí của ${standard ? `chủ đề ${standard.name}` : 'bộ tiêu chí mặc định'}, để làm mốc so sánh khi chấm thiết kế của bạn.`}
                action={button}
              />
            )
          ) : (
            <>
              {isOutOfDate && (
                <Banner tone="warning" className="mb-2">
                  Điểm này chấm theo bộ tiêu chí cũ nên không còn dùng để so sánh. Bạn chấm lại.
                </Banner>
              )}
              {score.isSimulated && !isOutOfDate && (
                <Banner tone="warning" className="mb-2">
                  Điểm giả lập, chưa chấm từ ảnh. Người cài ThumbDesk cho bạn có thể bật Research agent thật.
                </Banner>
              )}
              <table className="w-full table-fixed text-left text-xs">
                <thead className="text-text-3">
                  <tr>
                    <th className="w-36 pb-1 font-normal">Criterion</th>
                    <th className="w-14 pb-1 text-right font-normal">Score</th>
                    <th className="pb-1 pl-3 font-normal">What this thumbnail does</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rubric.map((c) => {
                    const found = score.criteria?.find((x) => x.id === c.id);
                    return (
                      <tr key={c.id}>
                        <th scope="row" className="py-1.5 pr-2 align-top font-normal text-text">
                          {c.label}
                        </th>
                        <td className="num py-1.5 text-right align-top">{found ? `${found.score}/${c.max}` : '—'}</td>
                        <td className="py-1.5 pl-3 align-top text-text-2">{found?.note ?? '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-border-strong">
                    <th scope="row" className="py-1.5 font-semibold">
                      Total
                    </th>
                    <td className="num py-1.5 text-right font-semibold">{score.scoreTotal ?? '—'}/100</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
              <p className="mt-2 text-[11px] text-text-3">AI · Research agent. Bảng này là mốc so sánh ở bước Evaluate, và Critic agent nhìn mẫu khi chấm thiết kế của bạn.</p>
            </>
          )}
        </>
      )}
    </Panel>
  );
}
