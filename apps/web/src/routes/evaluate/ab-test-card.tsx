import type { AbTest, DesignOption } from '@thumbdesk/shared';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { formatPercentBp } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Banner, ProgressBar, Skeleton } from '@/components/ui/feedback';
import { Segmented } from '@/components/ui/field';
import { StatusDot } from '@/components/ui/status';
import { useAbTest, useStartAbTest, useStopAbTest } from './useEvaluate';

type Method = AbTest['method'];
const DURATION_DAYS = 14;

function armStats(test: AbTest, optionId: string) {
  const days = test.days.filter((d) => d.optionId === optionId);
  const impressions = days.reduce((s, d) => s + d.impressions, 0);
  const ctrBp = impressions === 0 ? null : Math.round(days.reduce((s, d) => s + d.ctrBp * d.impressions, 0) / impressions);
  const watchBp = days.length === 0 ? null : Math.round(days.reduce((s, d) => s + d.watchTimeShareBp, 0) / days.length);
  return { impressions, ctrBp, watchBp };
}

export function AbTestCard({
  projectId,
  options,
  currentOptionId,
  challengerId,
  canStart,
  onUseOption,
}: {
  projectId: string;
  options: DesignOption[];
  currentOptionId: string;
  challengerId: string | undefined;
  canStart: boolean;
  onUseOption: (optionId: string) => void;
}) {
  const [method, setMethod] = useState<Method>('take_turns');
  const test = useAbTest(projectId);
  const start = useStartAbTest(projectId);
  const stop = useStopAbTest(projectId);
  const data = test.data;
  const label = (id: string) => options.find((o) => o.id === id)?.label ?? '?';
  const isRunning = data?.status === 'active' || data?.status === 'pending';
  const lastDay = data?.days.reduce((m, d) => Math.max(m, d.day), 0) ?? 0;
  const winner = data?.winnerOptionId;

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">A/B test</h2>
        {data?.isSimulated && <StatusDot tone="warning" label="Simulated data" />}
      </div>
      <div className="mt-2">
        <Segmented
          ariaLabel="A/B test method"
          value={method}
          onChange={setMethod}
          options={[
            { value: 'take_turns', label: 'Take turns' },
            { value: 'youtube_test', label: 'YouTube test' },
          ]}
        />
      </div>
      <p className="mt-2 text-xs text-text-2">
        {method === 'take_turns'
          ? `Take turns: phần mềm tự đổi thumbnail trên video theo ngày và đọc CTR, watch time từ YouTube. Mặc định ${DURATION_DAYS} ngày.`
          : 'YouTube test: gửi hai thumbnail vào tính năng test có sẵn của YouTube Studio; YouTube chọn bản thắng theo watch time. Chưa xác nhận có API cho tính năng này.'}{' '}
        Chưa nối kênh thật nên số liệu là mô phỏng.
      </p>

      {test.isLoading ? (
        <Skeleton className="mt-3 h-24" />
      ) : test.isError ? (
        <Banner tone="danger" className="mt-3" action={<Button size="sm" onClick={() => void test.refetch()}>Retry</Button>}>
          {errorMessage(test.error)}
        </Banner>
      ) : data ? (
        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-text-2">{data.method === 'take_turns' ? 'Take turns' : 'YouTube test'}</span>
            <span className="num text-xs">{data.status === 'archived' ? `Finished · ${data.durationDays} days` : data.status === 'failed' ? 'Failed' : `Day ${lastDay} of ${data.durationDays}`}</span>
          </div>
          <ProgressBar value={data.status === 'archived' ? 1 : lastDay / data.durationDays} tone={data.status === 'archived' ? 'success' : 'accent'} />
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
              {[data.optionAId, data.optionBId].map((id) => {
                const s = armStats(data, id);
                return (
                  <tr key={id} className={winner === id ? 'text-success' : undefined}>
                    <td className="py-1">
                      Option {label(id)}
                      {winner === id && ' · winner'}
                    </td>
                    <td className="num py-1 text-right text-xs">{s.impressions.toLocaleString()}</td>
                    <td className="num py-1 text-right text-xs">{s.ctrBp === null ? '—' : formatPercentBp(s.ctrBp)}</td>
                    <td className="num py-1 text-right text-xs">{s.watchBp === null ? '—' : formatPercentBp(s.watchBp)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="flex flex-wrap gap-2 pt-1">
            {isRunning && (
              <Button size="sm" variant="outline" onClick={() => stop.mutate(data.id)} disabled={stop.isPending}>
                Stop test
              </Button>
            )}
            {winner && winner !== currentOptionId && (
              <Button size="sm" variant="outline" onClick={() => onUseOption(winner)}>
                Use option {label(winner)}
              </Button>
            )}
            {winner && winner === currentOptionId && <p className="text-xs text-text-2">Option {label(winner)} là bản bạn đang chọn để xuất.</p>}
            {!isRunning && challengerId && (
              <Button size="sm" variant="ghost" onClick={() => start.mutate({ method, optionAId: currentOptionId, optionBId: challengerId, durationDays: DURATION_DAYS })} disabled={!canStart || start.isPending}>
                Run again
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-3">
          {challengerId ? (
            <Button size="sm" variant="outline" onClick={() => start.mutate({ method, optionAId: currentOptionId, optionBId: challengerId, durationDays: DURATION_DAYS })} disabled={!canStart || start.isPending}>
              Start A/B test · option {label(currentOptionId)} vs {label(challengerId)}
            </Button>
          ) : (
            <p className="text-xs text-text-2">Cần ít nhất hai phương án để chạy A/B test.</p>
          )}
        </div>
      )}
      {start.isError && <p className="mt-2 text-xs text-danger">{errorMessage(start.error)}</p>}
    </Card>
  );
}
