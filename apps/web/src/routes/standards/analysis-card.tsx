import { AGENT_META, MAX_ANALYSIS_PICTURES, isCustomCriterionId, type Standard, type StandardAnalysis, type StandardTemplate } from '@thumbdesk/shared';
import { Check, Sparkles, X } from 'lucide-react';
import { errorMessage, fileUrl } from '@/lib/api';
import { cn } from '@/lib/cn';
import { TemplateGuideLines, TemplateOverPicture, TemplatePreview } from '@/components/template-preview';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Banner, ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { StatusDot } from '@/components/ui/status';
import { useDecideCriteria, useDecideTemplate, useStandardAnalysis, useStartAnalysis } from '@/data/use-standards';
import { usePriceSuffix } from '@/components/use-credits';

function ProposedCriteria({ standard, analysis }: { standard: Standard; analysis: StandardAnalysis }) {
  const decide = useDecideCriteria();
  const proposed = analysis.criteria ?? [];
  // The proposal is a whole list: current criteria it leaves out are dropped when the user keeps it.
  const dropped = standard.criteria.filter((c) => !proposed.some((p) => p.id === c.id));
  const added = proposed.filter((p) => !standard.criteria.some((c) => c.id === p.id)).length;
  const isStale = analysis.basedOnVersion !== standard.version;
  return (
    <section aria-label="Proposed criteria">
      <div className="mb-2 flex items-center gap-3">
        <h3 className="text-sm font-medium">Proposed scoring criteria</h3>
        <StatusDot tone="accent" label="AI · Research agent" className="text-xs text-text-2" />
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => decide.mutate({ analysisId: analysis.id, decision: 'discarded' })} disabled={decide.isPending}>
          <X className="h-3.5 w-3.5" aria-hidden />
          Discard
        </Button>
        <Button size="sm" variant="outline" onClick={() => decide.mutate({ analysisId: analysis.id, decision: 'kept' })} disabled={decide.isPending}>
          <Check className="h-3.5 w-3.5" aria-hidden />
          Keep criteria · save as version {standard.version + 1}
        </Button>
      </div>
      {(added > 0 || dropped.length > 0) && (
        <p className="mb-2 text-xs text-text-2">
          Agent đề xuất đổi cả danh sách cho hợp loại nội dung này: {[added > 0 ? `thêm ${added} tiêu chí` : '', dropped.length > 0 ? `bỏ ${dropped.length} tiêu chí` : ''].filter(Boolean).join(', ')}. Tổng vẫn là 100.
        </p>
      )}
      {isStale && <p className="mb-2 text-xs text-warning">Đề xuất này viết theo version {analysis.basedOnVersion}; bạn đã lưu version {standard.version} sau đó. Giữ đề xuất sẽ thay các tiêu chí hiện tại.</p>}
      {decide.isError && <p className="mb-2 text-xs text-danger">{errorMessage(decide.error)}</p>}
      <div className="overflow-hidden rounded border border-border">
        <table className="w-full text-left text-xs">
          <thead className="bg-surface-2 text-text-3">
            <tr>
              <th className="w-44 px-2.5 py-1.5 font-medium">Criterion</th>
              <th className="w-24 px-2.5 py-1.5 font-medium">Max points</th>
              <th className="px-2.5 py-1.5 font-medium">Full points when</th>
              <th className="px-2.5 py-1.5 font-medium">Low points when</th>
              <th className="w-56 px-2.5 py-1.5 font-medium">Why</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {proposed.map((next) => {
              const now = standard.criteria.find((c) => c.id === next.id);
              const moved = now ? next.max - now.max : 0;
              return (
                <tr key={next.id} className="align-top">
                  <td className="px-2.5 py-2">
                    <span className="font-medium text-text">{next.label}</span>
                    {!now && <StatusDot tone="accent" label={isCustomCriterionId(next.id) ? 'New · written for this topic' : 'New · ready-made'} className="mt-0.5 text-[11px] text-text-2" />}
                    <span className="mt-0.5 block text-text-3">{next.guidance}</span>
                    {!now && <span className="mt-0.5 block text-text-3">{next.fixAgent ? `Fix with AI goes to ${AGENT_META[next.fixAgent].label}` : 'No agent fixes it · you fix it by hand'}</span>}
                  </td>
                  <td className="num px-2.5 py-2">
                    {!now ? (
                      <span>
                        <span className="font-medium text-text">{next.max}</span>
                        <span className="block text-text-3">new</span>
                      </span>
                    ) : moved === 0 ? (
                      <span>{next.max}</span>
                    ) : (
                      <span>
                        <span className="text-text-3 line-through">{now.max}</span> <span className="font-medium text-text">{next.max}</span>
                        <span className="block text-text-3">{moved > 0 ? `+${moved}` : moved} points</span>
                      </span>
                    )}
                  </td>
                  <td className="px-2.5 py-2 text-text-2">{next.high}</td>
                  <td className="px-2.5 py-2 text-text-2">{next.low}</td>
                  <td className="px-2.5 py-2 text-text-3">{next.reason}</td>
                </tr>
              );
            })}
            {dropped.map((now) => (
              <tr key={now.id} className="align-top">
                <td className="px-2.5 py-2">
                  <span className="font-medium text-text-3 line-through">{now.label}</span>
                  <StatusDot tone="warning" label="Removed from this topic" className="mt-0.5 text-[11px] text-text-2" />
                </td>
                <td className="num px-2.5 py-2">
                  <span className="text-text-3 line-through">{now.max}</span>
                  <span className="block text-text-3">removed</span>
                </td>
                <td className="px-2.5 py-2 text-text-3" colSpan={2}>
                  Giữ đề xuất thì chủ đề này không chấm tiêu chí này nữa. Bạn thêm lại được ở thẻ Scoring criteria.
                </td>
                <td className="px-2.5 py-2 text-text-3">{analysis.removedCriteria.find((r) => r.id === now.id)?.reason ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ProposedTemplate({ template, sourceLabel, isFull }: { template: StandardTemplate; sourceLabel: string | null; isFull: boolean }) {
  const decide = useDecideTemplate();
  return (
    <li className="flex flex-col rounded border border-accent/50 bg-bg/40 p-2.5">
      <div className="grid grid-cols-2 gap-2">
        <figure>
          {template.sourceFileId ? <TemplateOverPicture layout={template.layout} imageUrl={fileUrl(template.sourceFileId)} /> : <TemplatePreview layout={template.layout} />}
          <figcaption className="mt-1 truncate text-[11px] text-text-3">Read from{sourceLabel ? `: ${sourceLabel}` : ' a thumbnail'}</figcaption>
        </figure>
        <figure>
          <TemplatePreview layout={template.layout} />
          <figcaption className="mt-1 text-[11px] text-text-3">The template</figcaption>
        </figure>
      </div>
      <p className="mt-2 text-sm font-medium">{template.name}</p>
      {template.note && (
        <p className="mt-0.5 text-xs text-text-2">
          <span className="text-text-3">Use when · </span>
          {template.note}
        </p>
      )}
      <TemplateGuideLines template={template} className="mt-2" />
      {decide.isError && <p className="mt-2 text-xs text-danger">{errorMessage(decide.error)}</p>}
      <div className="mt-auto flex items-center gap-2 pt-2.5">
        <StatusDot tone="accent" label="AI · Research agent" className="text-[11px] text-text-2" />
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => decide.mutate({ templateId: template.id, decision: 'discarded' })} disabled={decide.isPending}>
          Discard
        </Button>
        <Button size="sm" variant="outline" onClick={() => decide.mutate({ templateId: template.id, decision: 'kept' })} disabled={decide.isPending || isFull} title={isFull ? 'Chủ đề đã đủ mẫu. Bạn xoá bớt mẫu không dùng.' : undefined}>
          <Check className="h-3.5 w-3.5" aria-hidden />
          Keep template
        </Button>
      </div>
    </li>
  );
}

/**
 * The research agent's reading of the topic's standard thumbnails: proposed criteria and
 * proposed design templates. The user starts it, then keeps or discards each proposal;
 * nothing is used for scoring or for designs before that.
 */
export function AnalysisCard({ standard, isFull }: { standard: Standard; isFull: boolean }) {
  const analysis = useStandardAnalysis(standard.id);
  const start = useStartAnalysis(standard.id);
  const price = usePriceSuffix(['standard_analysis']);
  const a = analysis.data ?? null;
  const count = standard.references.length;
  const isRunning = a?.status === 'running' || start.isPending;
  const unread = a && a.status === 'done' ? standard.references.filter((r) => !a.referenceIds.includes(r.id)).length : 0;
  const labelOf = (referenceId: string | null) => standard.references.find((r) => r.id === referenceId)?.label ?? null;
  const reading = Math.min(count, MAX_ANALYSIS_PICTURES);

  const run = (
    <Button size="sm" variant="outline" className="shrink-0" onClick={() => start.mutate()} disabled={isRunning || count === 0 || standard.isDeleted} title={count === 0 ? 'Thêm một thumbnail chuẩn trước' : undefined}>
      <Sparkles className={cn('h-3.5 w-3.5', isRunning && 'animate-pulse')} aria-hidden />
      {isRunning ? 'Research agent is reading…' : `${a ? 'Analyze again' : reading === 0 ? 'Analyze with AI' : `Analyze ${reading} ${reading === 1 ? 'thumbnail' : 'thumbnails'} with AI`}${price}`}
    </Button>
  );

  // Templates proposed by this reading or an earlier one stay until the user decides, also when a later reading fails.
  const waiting =
    a && a.proposedTemplates.length > 0 ? (
      <section aria-label="Proposed templates">
        <h3 className="mb-2 text-sm font-medium">
          Proposed design templates <span className="num font-normal text-text-3">{a.proposedTemplates.length} waiting for you</span>
        </h3>
        <ul className="grid grid-cols-2 gap-3 2xl:grid-cols-3">
          {a.proposedTemplates.map((t) => (
            <ProposedTemplate key={t.id} template={t} sourceLabel={labelOf(t.sourceReferenceId)} isFull={isFull} />
          ))}
        </ul>
      </section>
    ) : null;

  return (
    <Card id="ai-analysis">
      <header className="mb-3 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">What the AI reads from them</h2>
          <p className="mt-0.5 text-xs text-text-2">
            Research agent xem các thumbnail chuẩn cùng số liệu bạn nhập, rồi đề xuất tiêu chí chấm và mẫu thiết kế cho chủ đề này. Bạn giữ hoặc bỏ từng đề xuất; chưa giữ thì chưa dùng.
            {count > MAX_ANALYSIS_PICTURES ? ` Mỗi lần agent đọc ${MAX_ANALYSIS_PICTURES} ảnh có kết quả tốt nhất.` : ''}
          </p>
        </div>
        {run}
      </header>
      {start.isError && (
        <Banner tone="danger" className="mb-3">
          {errorMessage(start.error)}
        </Banner>
      )}
      {analysis.isLoading ? (
        <SkeletonRows rows={3} />
      ) : analysis.isError ? (
        <ErrorState message={errorMessage(analysis.error)} onRetry={() => void analysis.refetch()} />
      ) : isRunning ? (
        <div>
          <StatusDot tone="accent" isPulsing label={`Research agent working · reading ${a?.referenceIds.length ?? reading} ${(a?.referenceIds.length ?? reading) === 1 ? 'thumbnail' : 'thumbnails'}`} className="mb-3 text-sm" />
          <SkeletonRows rows={3} />
        </div>
      ) : !a ? (
        <p className="rounded border border-dashed border-border px-3 py-3 text-sm text-text-2">
          {count === 0 ? 'Chưa có gì để đọc. Bạn thêm một thumbnail chuẩn ở thẻ phía trên.' : 'Research agent chưa đọc các thumbnail của chủ đề này. Bạn bấm Analyze để nhận đề xuất tiêu chí và mẫu thiết kế.'}
        </p>
      ) : a.status === 'failed' ? (
        <div className="space-y-4">
          <Banner tone="danger">{a.errorMessage ?? 'Research agent gặp lỗi. Bạn chạy lại.'}</Banner>
          {waiting}
        </div>
      ) : a.isSimulated ? (
        <Banner tone="warning">{a.summary}</Banner>
      ) : (
        <div className="space-y-4">
          <p className="text-sm">{a.summary}</p>
          {unread > 0 && (
            <p className="text-xs text-warning">
              Có {unread} thumbnail thêm sau lần phân tích này. Bạn bấm Analyze again để agent đọc cả ảnh mới.
            </p>
          )}
          {a.criteria && a.criteriaDecision === null ? (
            <ProposedCriteria standard={standard} analysis={a} />
          ) : (
            <StatusDot
              tone={a.criteriaDecision === 'kept' ? 'success' : 'neutral'}
              className="text-xs text-text-2"
              label={
                a.criteriaDecision === 'kept'
                  ? 'Criteria proposal kept · saved as a version'
                  : a.criteriaDecision === 'discarded'
                    ? 'Criteria proposal discarded'
                    : 'No change to the criteria proposed · the current ones already fit these thumbnails'
              }
            />
          )}
          {waiting ?? <StatusDot tone="neutral" className="text-xs text-text-2" label="No template proposal is waiting" />}
        </div>
      )}
    </Card>
  );
}
