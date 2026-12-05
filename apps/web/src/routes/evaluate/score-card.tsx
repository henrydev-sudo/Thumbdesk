import { APPROVAL_THRESHOLD, RUBRIC_V1, isCriterionGood, type CriterionResult, type Evaluation, type FixAgentId, type OptionLabel, type RubricCriterion, type Standard } from '@thumbdesk/shared';
import { Loader2, Wand2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Banner, ProgressBar, SkeletonRows } from '@/components/ui/feedback';
import { StatusDot } from '@/components/ui/status';

/** The topic's wording for one criterion, shown on request under the critic's reason. */
function CriterionStandard({ rule }: { rule: RubricCriterion }) {
  const lines = [
    { label: 'Xem gì', text: rule.guidance },
    { label: 'Trọn điểm khi', text: rule.high },
    { label: 'Điểm thấp khi', text: rule.low },
  ].filter((l) => l.text.trim());
  if (lines.length === 0) return null;
  return (
    <details className="mt-1.5 text-xs text-text-3">
      <summary className="cursor-pointer select-none hover:text-text-2">Standard for this criterion</summary>
      <dl className="mt-1 space-y-0.5 rounded bg-surface-2/60 px-2 py-1.5">
        {lines.map((l) => (
          <div key={l.label} className="flex gap-2">
            <dt className="w-24 shrink-0 text-text-3">{l.label}</dt>
            <dd className="min-w-0 flex-1 text-text-2">{l.text}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function CriterionRow({ c, rule, onFix, canFix, isFixing, referenceAverage }: { c: CriterionResult; rule: RubricCriterion | undefined; onFix: () => void; canFix: boolean; isFixing: boolean; referenceAverage: number | undefined }) {
  const ratio = c.max === 0 ? 0 : c.score / c.max;
  const isGood = isCriterionGood(c);
  return (
    <li className="py-2">
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-sm">{c.label}</p>
        {referenceAverage !== undefined && (
          <span className="num shrink-0 text-[11px] text-text-3" title="Điểm trung bình của ảnh tham chiếu ở tiêu chí này">
            refs {referenceAverage.toFixed(1)}
          </span>
        )}
        <span className="num shrink-0 text-xs">
          {c.score}/{c.max}
        </span>
      </div>
      <ProgressBar className="mt-1.5" value={ratio} tone={isGood ? 'success' : 'warning'} />
      <div className="mt-1.5 flex items-start gap-3">
        <p className="min-w-0 flex-1 text-xs text-text-2">{c.reason}</p>
        {c.fixAgent && c.score < c.max && (
          <Button size="sm" variant="outline" onClick={onFix} disabled={!canFix}>
            {isFixing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Wand2 className="h-3.5 w-3.5" aria-hidden />}
            {isFixing ? 'Working' : 'Fix with AI'}
          </Button>
        )}
      </div>
      {rule && <CriterionStandard rule={rule} />}
    </li>
  );
}

export function ScoreCard({
  label,
  standard,
  referenceAverages,
  evaluation,
  isCurrent,
  isLoading,
  isScoring,
  canAct,
  fixingAgent,
  onFix,
  onScore,
}: {
  label: OptionLabel;
  standard: Standard | null;
  referenceAverages: Map<string, number>;
  evaluation: Evaluation | null;
  isCurrent: boolean;
  isLoading: boolean;
  isScoring: boolean;
  canAct: boolean;
  fixingAgent: string | null;
  onFix: (agentId: FixAgentId) => void;
  onScore: () => void;
}) {
  const total = evaluation?.total ?? 0;
  const isPass = total >= APPROVAL_THRESHOLD;
  const isSimulated = Boolean(evaluation?.isSimulated);
  // The wording is shown only for the version the score was made on, so it is what the critic read.
  const rules = standard && evaluation && evaluation.standardVersionId === standard.versionId ? standard.criteria : [];
  return (
    <Card className="flex min-h-0 flex-col">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Score · option {label}</h2>
          <p className="text-xs text-text-2">
            {evaluation && isCurrent ? evaluation.criteria.length : standard ? standard.criteria.length : RUBRIC_V1.length} tiêu chí, {standard ? `chủ đề ${standard.name} v${standard.version}` : 'bộ tiêu chí mặc định v1'}. Ngưỡng duyệt {APPROVAL_THRESHOLD}/100.
          </p>
        </div>
        {evaluation && (
          <div className="text-right">
            <p className="num text-xl font-semibold">
              {total}
              <span className="text-sm text-text-2">/100</span>
            </p>
            {isSimulated ? (
              <span className="mt-1 inline-flex rounded bg-warning/15 px-2 py-0.5">
                <StatusDot tone="warning" label="Simulated score" />
              </span>
            ) : (
              <span className={cn('mt-1 inline-flex rounded px-2 py-0.5', isPass ? 'bg-success/15' : 'bg-danger/15')}>
                <StatusDot tone={isPass ? 'success' : 'danger'} label={isPass ? `Pass · minimum ${APPROVAL_THRESHOLD}` : `Below ${APPROVAL_THRESHOLD} · fix before approving`} />
              </span>
            )}
          </div>
        )}
      </header>
      {isSimulated && (
        <Banner tone="warning" className="mt-3">
          Đây là điểm giả lập, không phải điểm chấm từ thiết kế của bạn, nên chưa duyệt được. Người cài ThumbDesk cho bạn có thể bật Critic agent thật. Khi đó bạn chấm lại để có điểm thật.
        </Banner>
      )}
      {evaluation && !isCurrent && !isScoring && (
        <Banner
          tone="warning"
          className="mt-3"
          action={
            <Button size="sm" variant="outline" onClick={onScore} disabled={!canAct}>
              Score again
            </Button>
          }
        >
          {(evaluation.standardVersionId ?? null) !== (standard?.versionId ?? null)
            ? 'Điểm này chấm theo chủ đề hoặc bộ tiêu chí khác. Bạn chấm lại theo chủ đề hiện tại.'
            : 'Điểm này của bản trước. Thiết kế đã đổi, bạn chấm lại.'}
        </Banner>
      )}
      {isLoading || (isScoring && !evaluation) ? (
        <div className="mt-3">
          <p className="mb-2 flex items-center gap-2 text-xs text-text-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" aria-hidden />
            Critic agent đang chấm…
          </p>
          <SkeletonRows rows={standard ? standard.criteria.length : RUBRIC_V1.length} />
        </div>
      ) : !evaluation ? (
        <div className="mt-4 flex flex-col items-start gap-2">
          <p className="text-xs text-text-2">Phương án này chưa được chấm. Critic agent chấm theo {standard ? `${standard.criteria.length} tiêu chí của chủ đề ${standard.name}` : `${RUBRIC_V1.length} tiêu chí mặc định`}.</p>
          <Button size="sm" variant="outline" onClick={onScore} disabled={!canAct}>
            Score option {label}
          </Button>
        </div>
      ) : (
        <ul className={cn('scrollbar-thin mt-2 min-h-0 flex-1 divide-y divide-border overflow-y-auto pr-1', isScoring && 'opacity-60')}>
          {evaluation.criteria.map((c) => (
            <CriterionRow key={c.id} c={c} rule={rules.find((r) => r.id === c.id)} referenceAverage={isCurrent ? referenceAverages.get(c.id) : undefined} canFix={canAct && isCurrent} isFixing={fixingAgent === c.fixAgent} onFix={() => onFix(c.fixAgent as FixAgentId)} />
          ))}
        </ul>
      )}
    </Card>
  );
}
