import type { Benchmark, DesignDocument, Standard } from '@thumbdesk/shared';
import { fileUrl } from '@/lib/api';
import { benchmarkSource, realResult } from '@/lib/format';
import { DocumentView } from '@/canvas/document-view';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { Button } from '@/components/ui/button';
import { StatusDot } from '@/components/ui/status';

function RealResult({ b }: { b: Benchmark }) {
  const result = realResult(b);
  if (!result) return <span className="text-text-3">—</span>;
  return (
    <>
      <span title={b.metricKind === 'views_multiple' ? 'Số view chia cho view trung vị của kênh' : undefined}>{result.main}</span>
      {result.sub && <span className="block text-text-3">{result.sub}</span>}
    </>
  );
}

export function BenchmarkTable({
  yours,
  yoursLabel,
  yourScore,
  isYourScoreSimulated,
  benchmarks,
  standard,
  onRefresh,
  canRefresh,
}: {
  yours: DesignDocument | null;
  yoursLabel: string;
  yourScore: number | null;
  isYourScoreSimulated: boolean;
  benchmarks: Benchmark[];
  standard: Standard | null;
  onRefresh: () => void;
  canRefresh: boolean;
}) {
  const scored = benchmarks.filter((b) => b.scoreTotal !== null).sort((a, b) => (b.scoreTotal ?? 0) - (a.scoreTotal ?? 0));
  const rank = yourScore === null ? null : 1 + scored.filter((b) => (b.scoreTotal ?? 0) > yourScore).length;
  return (
    <Card>
      <h2 className="text-lg font-semibold">Compare with references</h2>
      <p className="mb-2 text-xs text-text-2">
        {standard ? `Ảnh tham chiếu của chủ đề ${standard.name}, chấm bằng cùng bộ tiêu chí version ${standard.version} với thiết kế.` : 'Chưa chọn chủ đề nên không có ảnh tham chiếu mới.'}{benchmarks.some((b) => b.source === 'idea') && ' Mẫu ý tưởng bạn đã cho chấm ở bước Resources cũng nằm trong bảng.'} Real result là CTR hoặc lượt xem bạn nhập ở trang Standards; trống nếu chưa nhập.
        {scored.length > 0 && (isYourScoreSimulated || scored.some((b) => b.isSimulated)) &&
          ' Điểm có nhãn Simulated score là điểm giả lập, không phải điểm chấm từ ảnh, nên thứ hạng chỉ để xem thử. Người cài ThumbDesk cho bạn có thể bật agent thật.'}
      </p>
      {scored.length === 0 ? (
        <EmptyState
          text={standard && standard.references.length > 0 ? 'Ảnh tham chiếu chưa được chấm.' : 'Chưa có ảnh tham chiếu. Bạn chọn chủ đề và thêm ảnh ở bước Resources.'}
          action={
            standard && standard.references.length > 0 ? (
              <Button size="sm" onClick={onRefresh} disabled={!canRefresh}>
                Score references
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {rank !== null && (
            <p className="mb-2 text-sm">
              Yours ranks <span className="num">{rank}</span> of <span className="num">{scored.length + 1}</span> on the same criteria.
            </p>
          )}
          <table className="w-full table-fixed text-left text-xs">
            <thead className="text-text-3">
              <tr>
                <th className="pb-1 font-normal">Thumbnail</th>
                <th className="w-12 pb-1 text-right font-normal">Score</th>
                <th className="w-[4.5rem] whitespace-nowrap pb-1 text-right font-normal">Real result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr className="bg-accent-soft">
                <td className="py-1.5 pl-1">
                  <div className="flex items-center gap-2">
                    <DocumentView document={yours} width={56} />
                    <div>
                      <p className="text-text">{yoursLabel}</p>
                      {isYourScoreSimulated ? <StatusDot tone="warning" label="Simulated score" className="text-[11px] text-text-2" /> : <p className="text-[11px] text-text-2">Not published yet</p>}
                    </div>
                  </div>
                </td>
                <td className="num py-1.5 text-right text-xs">{yourScore ?? '—'}</td>
                <td className="py-1.5 pr-1 text-right text-text-3">—</td>
              </tr>
              {scored.map((b) => (
                <tr key={b.id}>
                  <td className="py-1.5 pl-1">
                    <div className="flex items-center gap-2">
                      <img src={fileUrl(b.thumbnailFileId)} alt="" className="aspect-video w-14 rounded object-cover" loading="lazy" />
                      <div className="min-w-0">
                        <p className="truncate text-text" title={b.label}>
                          {b.label}
                        </p>
                        {b.isSimulated ? (
                          <StatusDot tone="warning" label="Simulated score" className="text-[11px] text-text-2" />
                        ) : (
                          <p className="truncate text-[11px] text-text-2">{benchmarkSource(b)}</p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="num py-1.5 text-right text-xs">{b.scoreTotal}</td>
                  <td className="whitespace-nowrap py-1.5 pr-1 text-right font-mono text-[11px] text-text-2">
                    <RealResult b={b} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Card>
  );
}
