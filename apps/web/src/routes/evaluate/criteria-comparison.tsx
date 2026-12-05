import { APPROVAL_THRESHOLD, RUBRIC_V1, isCriterionGood, type Benchmark, type CriterionResult, type Evaluation, type FixAgentId, type OptionLabel, type RubricCriterion, type Standard } from '@thumbdesk/shared';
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

/** What the references scored on one criterion. */
type RefStats = { topic: number | undefined; samples: number | undefined; best: { score: number; label: string } | undefined };

function mean(values: number[]): number | undefined {
  return values.length === 0 ? undefined : values.reduce((a, b) => a + b, 0) / values.length;
}

/** Per criterion: the topic references' mean, your idea samples' mean, and the best reference. */
export function referenceStats(benchmarks: Benchmark[]): Map<string, RefStats> {
  const ids = new Set(benchmarks.flatMap((b) => (b.criteria ?? []).map((c) => c.id)));
  const scoreOf = (b: Benchmark, id: string) => b.criteria?.find((c) => c.id === id)?.score;
  return new Map(
    [...ids].map((id) => {
      const topic = benchmarks.filter((b) => b.source !== 'idea').flatMap((b) => scoreOf(b, id) ?? []);
      const samples = benchmarks.filter((b) => b.source === 'idea').flatMap((b) => scoreOf(b, id) ?? []);
      const best = benchmarks.reduce<RefStats['best']>((top, b) => {
        const v = scoreOf(b, id);
        return v !== undefined && (!top || v > top.score) ? { score: v, label: b.label } : top;
      }, undefined);
      return [id, { topic: mean(topic), samples: mean(samples), best }];
    }),
  );
}

const GRID = 'grid grid-cols-[minmax(0,1fr)_5.5rem_4.5rem_4.5rem_4.5rem_6.5rem] items-center gap-x-3';

function Num({ value, title }: { value: number | undefined; title?: string }) {
  return (
    <span className="num text-right text-xs text-text-2" title={title}>
      {value === undefined ? '—' : value.toFixed(1)}
    </span>
  );
}

/** Ahead, level or behind the reference mean; a dot plus a label. */
function Gap({ yours, against }: { yours: number; against: number | undefined }) {
  if (against === undefined) return <span className="text-right text-xs text-text-3">—</span>;
  const d = yours - against;
  const label = Math.abs(d) < 0.5 ? 'Level' : d > 0 ? `+${d.toFixed(1)} ahead` : `${d.toFixed(1)} behind`;
  return <StatusDot tone={Math.abs(d) < 0.5 ? 'muted' : d > 0 ? 'success' : 'warning'} label={label} className="justify-end text-[11px]" />;
}

function CriterionRow({ c, rule, onFix, canFix, isFixing, stats }: { c: CriterionResult; rule: RubricCriterion | undefined; onFix: () => void; canFix: boolean; isFixing: boolean; stats: RefStats | undefined }) {
  const ratio = c.max === 0 ? 0 : c.score / c.max;
  const isGood = isCriterionGood(c);
  return (
    <li className="py-2.5">
      <div className={GRID}>
        <p className="min-w-0 text-sm">{c.label}</p>
        <div>
          <p className="num text-right text-xs">
            {c.score}/{c.max}
          </p>
          <ProgressBar className="mt-1" value={ratio} tone={isGood ? 'success' : 'warning'} />
        </div>
        <Num value={stats?.topic} title="Trung bình ảnh tham chiếu của chủ đề" />
        <Num value={stats?.samples} title="Trung bình mẫu ý tưởng bạn đưa vào" />
        <Num value={stats?.best?.score} title={stats?.best ? `Cao nhất: ${stats.best.label}` : undefined} />
        <Gap yours={c.score} against={stats?.topic ?? stats?.samples} />
      </div>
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

export function CriteriaComparison({
  label,
  standard,
  benchmarks,
  staleReferences,
  onScoreReferences,
  unscoredSamples,
  onScoreSample,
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
  /** Reference pictures scored on the same topic version: topic references and your idea samples. */
  benchmarks: Benchmark[];
  /** Reference scores made on another topic version, which cannot be compared. */
  staleReferences: number;
  onScoreReferences: () => void;
  /** Your idea samples not yet scored on this topic version. */
  unscoredSamples: number;
  onScoreSample: () => void;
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
  const stats = referenceStats(benchmarks);
  const topicCount = benchmarks.filter((b) => b.source !== 'idea' && b.criteria?.length).length;
  const sampleCount = benchmarks.filter((b) => b.source === 'idea' && b.criteria?.length).length;
  const compared = evaluation && isCurrent ? evaluation.criteria.filter((c) => { const s = stats.get(c.id); return (s?.topic ?? s?.samples) !== undefined; }) : [];
  const notBehind = compared.filter((c) => { const s = stats.get(c.id); return c.score - ((s?.topic ?? s?.samples) ?? 0) > -0.5; }).length;
  return (
    <Card className="flex min-h-0 flex-col">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Criteria · option {label} against the references</h2>
          <p className="text-xs text-text-2">
            {evaluation && isCurrent ? evaluation.criteria.length : standard ? standard.criteria.length : RUBRIC_V1.length} tiêu chí, {standard ? `chủ đề ${standard.name} v${standard.version}` : 'bộ tiêu chí mặc định v1'}. Ngưỡng duyệt {APPROVAL_THRESHOLD}/100. So với {topicCount} ảnh tham chiếu của chủ đề và {sampleCount} mẫu ý tưởng của bạn, chấm cùng bộ tiêu chí.
          </p>
          {compared.length > 0 && (
            <StatusDot
              tone={notBehind === compared.length ? 'success' : notBehind >= compared.length / 2 ? 'warning' : 'danger'}
              label={`Level or ahead on ${notBehind} of ${compared.length} criteria`}
              className="mt-1.5"
            />
          )}
        </div>
        {evaluation && (
          <div className="shrink-0 text-right">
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
        <div className={cn('mt-3 min-h-0 flex-1', isScoring && 'opacity-60')}>
          <div className={cn(GRID, 'border-b border-border pb-1.5 text-[11px] text-text-3')}>
            <span>Criterion</span>
            <span className="text-right">Yours</span>
            <span className="text-right" title="Trung bình ảnh tham chiếu của chủ đề">Topic refs</span>
            <span className="text-right" title="Trung bình mẫu ý tưởng bạn đưa vào ở bước Resources">Your samples</span>
            <span className="text-right">Best ref</span>
            <span className="text-right">Vs refs</span>
          </div>
          {topicCount + sampleCount === 0 && (
            <div className="flex items-center gap-3 pt-2">
              <p className="min-w-0 flex-1 text-xs text-text-2">
                {staleReferences > 0
                  ? `${staleReferences} ảnh tham chiếu có điểm theo bản cũ của chủ đề nên chưa so được. Bạn chấm lại theo bản hiện tại.`
                  : 'Chưa có ảnh tham chiếu nào được chấm nên chưa so được. Bạn thêm ảnh tham chiếu cho chủ đề hoặc mẫu ý tưởng ở bước Resources.'}
              </p>
              {staleReferences > 0 && (
                <Button size="sm" variant="outline" onClick={onScoreReferences} disabled={!canAct}>
                  Score references
                </Button>
              )}
            </div>
          )}
          {unscoredSamples > 0 && (
            <div className="flex items-center gap-3 border-b border-border py-2">
              <p className="min-w-0 flex-1 text-xs text-text-2">{unscoredSamples} mẫu ý tưởng của bạn chưa được chấm theo bộ tiêu chí này. Chấm từng mẫu để có cột Your samples.</p>
              <Button size="sm" variant="outline" onClick={onScoreSample} disabled={!canAct}>
                Score next sample
              </Button>
            </div>
          )}
          <ul className="divide-y divide-border">
            {evaluation.criteria.map((c) => (
              <CriterionRow key={c.id} c={c} rule={rules.find((r) => r.id === c.id)} stats={isCurrent ? stats.get(c.id) : undefined} canFix={canAct && isCurrent} isFixing={fixingAgent === c.fixAgent} onFix={() => onFix(c.fixAgent as FixAgentId)} />
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
