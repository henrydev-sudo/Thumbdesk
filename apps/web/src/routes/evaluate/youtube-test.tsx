import type { AbTest } from '@thumbdesk/shared';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatBytes, formatDate, formatPercentBp } from '@/lib/format';
import { Button, buttonVariants } from '@/components/ui/button';
import { Banner } from '@/components/ui/feedback';
import { Input } from '@/components/ui/field';
import { useSaveAbTestResults, useStopAbTest } from './useEvaluate';

/** "53.7", "53,7" or "53.7%" → 5370 basis points; null when empty or not a percentage. */
export function parsePercentBp(text: string): number | null {
  const clean = text.trim().replace('%', '').replace(',', '.');
  if (clean === '' || !/^\d+(\.\d+)?$/.test(clean)) return null;
  const value = Math.round(Number(clean) * 100);
  return value >= 0 && value <= 10000 ? value : null;
}

function parseCount(text: string): number | null {
  const clean = text.trim().replace(/[.,\s]/g, '');
  return /^\d+$/.test(clean) ? Number(clean) : null;
}

type Row = { share: string; impressions: string; ctr: string };
const SAME = 'same';

/**
 * A YouTube test in progress: the images to upload in YouTube Studio's "Test & compare",
 * then the form for the results YouTube reports. The user runs the test; nothing here is
 * simulated or sent to YouTube.
 */
export function YoutubeTestInProgress({ test, label, projectId }: { test: AbTest; label: (optionId: string) => string; projectId: string }) {
  const save = useSaveAbTestResults(projectId);
  const stop = useStopAbTest(projectId);
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(test.arms.map((a) => [a.optionId, { share: '', impressions: '', ctr: '' }])));
  const [winnerChoice, setWinnerChoice] = useState<string | null>(null);

  const parsed = test.arms.map((a) => {
    const row = rows[a.optionId] ?? { share: '', impressions: '', ctr: '' };
    return {
      optionId: a.optionId,
      share: parsePercentBp(row.share),
      impressions: row.impressions.trim() === '' ? null : parseCount(row.impressions),
      ctr: row.ctr.trim() === '' ? null : parsePercentBp(row.ctr),
      hasBadOptional: (row.impressions.trim() !== '' && parseCount(row.impressions) === null) || (row.ctr.trim() !== '' && parsePercentBp(row.ctr) === null),
    };
  });
  const isComplete = parsed.every((p) => p.share !== null && !p.hasBadOptional);
  const total = parsed.reduce((s, p) => s + (p.share ?? 0), 0);
  const isSumOk = Math.abs(total - 10000) <= 100;
  const leader = isComplete ? [...parsed].sort((a, b) => (b.share ?? 0) - (a.share ?? 0))[0]?.optionId ?? null : null;
  const winner = winnerChoice ?? leader;
  const set = (optionId: string, field: keyof Row, value: string) => setRows((r) => ({ ...r, [optionId]: { ...(r[optionId] ?? { share: '', impressions: '', ctr: '' }), [field]: value } }));

  const submit = () => {
    if (!isComplete || !isSumOk) return;
    save.mutate({
      testId: test.id,
      results: parsed.map((p) => ({ optionId: p.optionId, watchTimeShareBp: p.share ?? 0, impressions: p.impressions, ctrBp: p.ctr })),
      winnerOptionId: winner === SAME ? null : winner,
    });
  };

  return (
    <div className="mt-3 space-y-3">
      <p className="text-xs text-text-2">Bắt đầu {formatDate(test.startedAt)} · YouTube chạy tối đa 2 tuần rồi báo kết quả trong YouTube Studio.</p>
      <ol className="space-y-3 text-sm">
        <li>
          <p className="font-medium">1. Download the images</p>
          <p className="text-xs text-text-2">JPG 1280 × 720, dưới 2 MB, dựng từ đúng bản thiết kế đã chấm.</p>
          <ul className="mt-1.5 divide-y divide-border rounded border border-border">
            {test.arms.map((arm) => (
              <li key={arm.optionId} className="flex items-center gap-3 px-3 py-1.5">
                <span className="flex-1 text-sm">Option {label(arm.optionId)}</span>
                <span className="num text-xs text-text-2">{arm.imageBytes === null ? '—' : formatBytes(arm.imageBytes)}</span>
                <a className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }))} href={`/api/ab-tests/${test.id}/images/${arm.optionId}`} download={`thumbnail-option-${label(arm.optionId)}.jpg`}>
                  <Download className="h-3.5 w-3.5" aria-hidden />
                  Download
                </a>
              </li>
            ))}
          </ul>
        </li>
        <li>
          <p className="font-medium">2. Start the test in YouTube Studio</p>
          <p className="text-xs text-text-2">
            Mở video trong YouTube Studio, ở mục Thumbnail chọn Test &amp; compare, tải các ảnh lên theo thứ tự {test.arms.map((a) => label(a.optionId)).join(', ')} rồi lưu. YouTube chia
            người xem cho từng ảnh và chọn bản thắng theo tỉ lệ thời gian xem.
          </p>
        </li>
        <li>
          <p className="font-medium">3. Enter the results</p>
          <p className="text-xs text-text-2">Khi YouTube báo xong, bạn chép số liệu từ YouTube Studio vào đây. Lượt hiển thị và CTR không bắt buộc.</p>
          <table className="mt-1.5 w-full text-xs">
            <thead className="text-text-3">
              <tr>
                <th className="py-1 text-left font-normal">Option</th>
                <th className="py-1 text-left font-normal">Watch time share</th>
                <th className="py-1 text-left font-normal">Impressions</th>
                <th className="py-1 text-left font-normal">CTR</th>
              </tr>
            </thead>
            <tbody>
              {test.arms.map((arm) => {
                const row = rows[arm.optionId] ?? { share: '', impressions: '', ctr: '' };
                const name = `Option ${label(arm.optionId)}`;
                return (
                  <tr key={arm.optionId}>
                    <td className="whitespace-nowrap py-1 pr-2">{name}</td>
                    <td className="py-1 pr-2">
                      <Input inputMode="decimal" placeholder="%" aria-label={`${name} watch time share`} value={row.share} onChange={(e) => set(arm.optionId, 'share', e.target.value)} />
                    </td>
                    <td className="py-1 pr-2">
                      <Input inputMode="numeric" placeholder="—" aria-label={`${name} impressions`} value={row.impressions} onChange={(e) => set(arm.optionId, 'impressions', e.target.value)} />
                    </td>
                    <td className="py-1">
                      <Input inputMode="decimal" placeholder="%" aria-label={`${name} CTR`} value={row.ctr} onChange={(e) => set(arm.optionId, 'ctr', e.target.value)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {isComplete && !isSumOk && <p className="mt-1 text-xs text-warning">Tỉ lệ thời gian xem cộng lại là {formatPercentBp(total)}. Tổng phải gần 100%.</p>}
          {parsed.some((p) => p.hasBadOptional) && <p className="mt-1 text-xs text-warning">Lượt hiển thị là số nguyên, CTR là phần trăm từ 0 đến 100.</p>}
          <fieldset className="mt-2">
            <legend className="text-xs text-text-3">YouTube's result</legend>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {test.arms.map((arm) => (
                <label key={arm.optionId} className="flex items-center gap-1.5">
                  <input type="radio" name={`winner-${test.id}`} className="accent-[#E040C8]" checked={winner === arm.optionId} onChange={() => setWinnerChoice(arm.optionId)} />
                  Option {label(arm.optionId)} won
                </label>
              ))}
              <label className="flex items-center gap-1.5">
                <input type="radio" name={`winner-${test.id}`} className="accent-[#E040C8]" checked={winner === SAME} onChange={() => setWinnerChoice(SAME)} />
                Performed the same
              </label>
            </div>
          </fieldset>
        </li>
      </ol>
      {(save.error || stop.error) && <Banner tone="danger">{errorMessage(save.error ?? stop.error)}</Banner>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={submit} disabled={!isComplete || !isSumOk || !winner || save.isPending}>
          Save results
        </Button>
        <Button size="sm" variant="ghost" onClick={() => stop.mutate(test.id)} disabled={stop.isPending}>
          Cancel test
        </Button>
      </div>
    </div>
  );
}

/** The results of a finished YouTube test, as the user entered them. */
export function YoutubeTestResults({ test, label }: { test: AbTest; label: (optionId: string) => string }) {
  if (!test.resultsEnteredAt) return <p className="mt-3 text-xs text-text-2">Test đã huỷ, chưa có kết quả.</p>;
  return (
    <table className="mt-3 w-full text-xs">
      <thead className="text-text-3">
        <tr>
          <th className="py-1 text-left font-normal">Option</th>
          <th className="py-1 text-right font-normal">Watch time share</th>
          <th className="py-1 text-right font-normal">Impressions</th>
          <th className="py-1 text-right font-normal">CTR</th>
        </tr>
      </thead>
      <tbody>
        {test.arms.map((arm) => (
          <tr key={arm.optionId} className={test.winnerOptionId === arm.optionId ? 'text-success' : undefined}>
            <td className="py-1">
              Option {label(arm.optionId)}
              {test.winnerOptionId === arm.optionId && ' · winner'}
            </td>
            <td className="num py-1 text-right text-xs">{arm.watchTimeShareBp === null ? '—' : formatPercentBp(arm.watchTimeShareBp)}</td>
            <td className="num py-1 text-right text-xs">{arm.impressions === null ? '—' : arm.impressions.toLocaleString()}</td>
            <td className="num py-1 text-right text-xs">{arm.ctrBp === null ? '—' : formatPercentBp(arm.ctrBp)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
