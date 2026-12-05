import { APPROVAL_THRESHOLD, type AbTest, type AgentRun, type DesignOption } from '@thumbdesk/shared';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { formatPercentBp } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Banner, ProgressBar, Skeleton } from '@/components/ui/feedback';
import { Checkbox, Segmented } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { useAbTest, useStartAbTest, useStopAbTest } from './useEvaluate';
import { YoutubeTestInProgress, YoutubeTestResults } from './youtube-test';

type Method = AbTest['method'];
const DURATION_DAYS = 14;
const MAX_OPTIONS: Record<Method, number> = { youtube_test: 3, take_turns: 2 };

function armStats(test: AbTest, optionId: string) {
  const days = test.days.filter((d) => d.optionId === optionId);
  const impressions = days.reduce((s, d) => s + d.impressions, 0);
  const ctrBp = impressions === 0 ? null : Math.round(days.reduce((s, d) => s + d.ctrBp * d.impressions, 0) / impressions);
  const watchBp = days.length === 0 ? null : Math.round(days.reduce((s, d) => s + d.watchTimeShareBp, 0) / days.length);
  return { impressions, ctrBp, watchBp };
}

/** Why an option cannot go into a YouTube test, or null when it can. */
function gateReason(score: number | null, isSimulated: boolean): string | null {
  if (score === null) return 'Chưa chấm bản hiện tại';
  if (score < APPROVAL_THRESHOLD) return `${score} điểm, dưới ${APPROVAL_THRESHOLD}`;
  return isSimulated ? `${score} điểm giả lập, cần điểm thật` : null;
}

/** The simulated Take turns run: day by day numbers from the simulated runner. */
function SimulatedTest({ test, label }: { test: AbTest; label: (id: string) => string }) {
  const lastDay = test.days.reduce((m, d) => Math.max(m, d.day), 0);
  return (
    <div className="mt-3 space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="text-text-2">Take turns</span>
        <span className="num text-xs">{test.status === 'archived' ? `Finished · ${test.durationDays} days` : test.status === 'failed' ? 'Failed' : `Day ${lastDay} of ${test.durationDays}`}</span>
      </div>
      <ProgressBar value={test.status === 'archived' ? 1 : lastDay / test.durationDays} tone={test.status === 'archived' ? 'success' : 'accent'} />
      <table className="w-full text-xs">
        <thead className="text-text-3">
          <tr>
            <th className="py-1 text-left font-normal">Option</th>
            <th className="py-1 text-right font-normal">Impressions</th>
            <th className="py-1 text-right font-normal">CTR</th>
            <th className="py-1 text-right font-normal">Watch time</th>
          </tr>
        </thead>
        <tbody>
          {[test.optionAId, test.optionBId].map((id) => {
            const s = armStats(test, id);
            return (
              <tr key={id} className={test.winnerOptionId === id ? 'text-success' : undefined}>
                <td className="py-1">
                  Option {label(id)}
                  {test.winnerOptionId === id && ' · winner'}
                </td>
                <td className="num py-1 text-right text-xs">{s.impressions.toLocaleString()}</td>
                <td className="num py-1 text-right text-xs">{s.ctrBp === null ? '—' : formatPercentBp(s.ctrBp)}</td>
                <td className="num py-1 text-right text-xs">{s.watchBp === null ? '—' : formatPercentBp(s.watchBp)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function AbTestCard({
  projectId,
  options,
  scoreOf,
  isScoreSimulated,
  currentOptionId,
  canStart,
  testRun,
  onUseOption,
}: {
  projectId: string;
  options: DesignOption[];
  /** Score of the option's current version, null when not scored. */
  scoreOf: (optionId: string) => number | null;
  /** True when that score came from the simulated critic; it cannot go on the live video. */
  isScoreSimulated: (optionId: string) => boolean;
  currentOptionId: string;
  canStart: boolean;
  /** The latest Test agent run, to show why a start failed. */
  testRun: AgentRun | undefined;
  onUseOption: (optionId: string) => void;
}) {
  const [method, setMethod] = useState<Method>('youtube_test');
  /** null until the user changes the choice: then the default below applies. */
  const [choice, setChoice] = useState<string[] | null>(null);
  const [isSettingUp, setIsSettingUp] = useState(false);
  const test = useAbTest(projectId);
  const start = useStartAbTest(projectId);
  const stop = useStopAbTest(projectId);
  const data = test.data;
  const label = (id: string) => options.find((o) => o.id === id)?.label ?? '?';
  const isActive = data?.status === 'active' || data?.status === 'pending';
  const winner = data?.winnerOptionId;

  const isAllowed = (o: DesignOption) => method === 'take_turns' || gateReason(scoreOf(o.id), isScoreSimulated(o.id)) === null;
  // Default choice: the open option first, then the best-scored others that may take part.
  const defaultChoice = () =>
    [...options]
      .filter(isAllowed)
      .sort((a, b) => (a.id === currentOptionId ? -1 : b.id === currentOptionId ? 1 : (scoreOf(b.id) ?? -1) - (scoreOf(a.id) ?? -1)))
      .slice(0, MAX_OPTIONS[method])
      .map((o) => o.id);
  const chosen = choice ?? defaultChoice();

  const picked = options.filter((o) => chosen.includes(o.id) && isAllowed(o));
  const toggle = (id: string) => setChoice(chosen.includes(id) ? chosen.filter((x) => x !== id) : chosen.length >= MAX_OPTIONS[method] ? chosen : [...chosen, id]);
  const canSubmit = canStart && !start.isPending && picked.length >= 2 && picked.length <= MAX_OPTIONS[method];
  const submit = () => start.mutate({ method, options: picked, durationDays: DURATION_DAYS }, { onSuccess: () => setIsSettingUp(false) });
  const showSetup = !isActive && (!data || isSettingUp);
  const failedStart = testRun?.status === 'failed' ? testRun.errorMessage : null;

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">A/B test</h2>
        {data && !showSetup && (data.isSimulated ? <StatusDot tone="warning" label="Simulated data" /> : <StatusDot tone="info" label={isActive ? 'Waiting for YouTube' : 'From YouTube Studio'} />)}
      </div>

      {test.isLoading ? (
        <Skeleton className="mt-3 h-24" />
      ) : test.isError ? (
        <Banner tone="danger" className="mt-3" action={<Button size="sm" onClick={() => void test.refetch()}>Retry</Button>}>
          {errorMessage(test.error)}
        </Banner>
      ) : showSetup ? (
        <div className="mt-2 space-y-3">
          <Segmented
            ariaLabel="A/B test method"
            value={method}
            onChange={(m) => {
              setMethod(m);
              setChoice(null);
            }}
            options={[
              { value: 'youtube_test', label: 'YouTube test' },
              { value: 'take_turns', label: 'Take turns · simulated' },
            ]}
          />
          <p className="text-xs text-text-2">
            {method === 'youtube_test'
              ? `Bạn chạy test bằng Test & compare của YouTube Studio, tối đa 3 thumbnail. Phần mềm chuẩn bị ảnh, bạn tải lên Studio, rồi nhập kết quả YouTube báo về. Chỉ phương án từ ${APPROVAL_THRESHOLD} điểm mới được đưa lên video.`
              : `Take turns cần nối kênh YouTube để tự đổi thumbnail theo ngày. Chưa nối kênh nên số liệu là mô phỏng, chỉ để xem thử. ${DURATION_DAYS} ngày, so hai phương án.`}
          </p>
          <div className="space-y-2">
            {options.map((o) => {
              const reason = method === 'youtube_test' ? gateReason(scoreOf(o.id), isScoreSimulated(o.id)) : null;
              const score = scoreOf(o.id);
              return (
                <Checkbox
                  key={o.id}
                  checked={chosen.includes(o.id) && reason === null}
                  disabled={reason !== null || start.isPending || (!chosen.includes(o.id) && chosen.length >= MAX_OPTIONS[method])}
                  onChange={() => toggle(o.id)}
                  label={`Option ${o.label}${o.id === currentOptionId ? ' · open now' : ''}`}
                  description={reason ?? (score === null ? 'Chưa chấm' : `${score} điểm${isScoreSimulated(o.id) ? ' giả lập' : ''}`)}
                />
              );
            })}
          </div>
          {picked.length < 2 && <p className="text-xs text-text-2">Chọn ít nhất hai phương án{method === 'youtube_test' ? ` có điểm thật từ ${APPROVAL_THRESHOLD}. Bạn chấm hoặc sửa phương án còn thiếu điểm trước` : ''}.</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={submit} disabled={!canSubmit}>
              {start.isPending
                ? method === 'youtube_test'
                  ? 'Preparing images…'
                  : 'Starting…'
                : method === 'youtube_test'
                  ? `Prepare ${picked.length} images for YouTube Studio`
                  : `Start simulated test · ${picked.map((o) => o.label).join(' vs ')}`}
            </Button>
            {data && (
              <Button size="sm" variant="ghost" onClick={() => setIsSettingUp(false)}>
                Back to last result
              </Button>
            )}
          </div>
          {failedStart && <p className="text-xs text-danger">{failedStart}</p>}
        </div>
      ) : data ? (
        <>
          {data.isSimulated ? (
            <SimulatedTest test={data} label={label} />
          ) : isActive ? (
            <YoutubeTestInProgress key={data.id} test={data} label={label} projectId={projectId} />
          ) : (
            <YoutubeTestResults test={data} label={label} />
          )}
          <div className="flex flex-wrap gap-2 pt-3">
            {isActive && data.isSimulated && (
              <Button size="sm" variant="outline" onClick={() => stop.mutate(data.id)} disabled={stop.isPending}>
                Stop test
              </Button>
            )}
            {winner && winner !== currentOptionId && (
              <Button size="sm" variant="outline" onClick={() => onUseOption(winner)}>
                Use option {label(winner)}
              </Button>
            )}
            {winner && winner === currentOptionId && <p className="text-xs text-text-2">Option {label(winner)} là bản bạn đang mở.</p>}
            {!isActive && (
              <Button size="sm" variant="ghost" onClick={() => setIsSettingUp(true)} disabled={!canStart}>
                New test
              </Button>
            )}
          </div>
        </>
      ) : null}
      {start.isError && <p className="mt-2 text-xs text-danger">{errorMessage(start.error)}</p>}
    </Card>
  );
}
